"""Deploy immutable images, run migrations once, and verify the ECS rollout.

Requires boto3 and AWS credentials (GitHub Actions uses OIDC).
Never logs secret values or creates cloud resources implicitly.
"""
import argparse
import os



TASK_FIELDS = {
    "family", "taskRoleArn", "executionRoleArn", "networkMode", "containerDefinitions", "volumes",
    "placementConstraints", "requiresCompatibilities", "cpu", "memory", "runtimePlatform", "ephemeralStorage",
}


def image_definition(current, api_image, web_image):
    import copy
    definition = copy.deepcopy({key: value for key, value in current.items() if key in TASK_FIELDS})
    images = {"api": api_image, "web": web_image}
    if {item["name"] for item in definition["containerDefinitions"]} != set(images):
        raise ValueError("Expected exactly the api and web containers.")
    for container in definition["containerDefinitions"]:
        container["image"] = images[container["name"]]
    return definition


def migration_definition(definition):
    import copy
    result = copy.deepcopy(definition)
    api = next(container for container in result["containerDefinitions"] if container["name"] == "api")
    api.pop("healthCheck", None)
    api.pop("dependsOn", None)
    api["command"] = ["sh", "-c", "python manage.py check --deploy --fail-level WARNING && python manage.py migrate --noinput"]
    result["containerDefinitions"] = [api]
    return result


def deploy(ecs, cluster, service_name, api_image, web_image, desired_count):
    service_response = ecs.describe_services(cluster=cluster, services=[service_name])
    if service_response.get("failures") or len(service_response["services"]) != 1:
        raise RuntimeError("ECS service was not found.")
    service = service_response["services"][0]
    previous = service["taskDefinition"]
    current = ecs.describe_task_definition(taskDefinition=previous)["taskDefinition"]
    definition = image_definition(current, api_image, web_image)
    migration = ecs.register_task_definition(**migration_definition(definition))["taskDefinition"]["taskDefinitionArn"]
    response = ecs.run_task(cluster=cluster, taskDefinition=migration, count=1, launchType="FARGATE", platformVersion="1.4.0", networkConfiguration=service["networkConfiguration"])
    if response.get("failures") or not response.get("tasks"):
        raise RuntimeError(f"Migration task could not start: {response.get('failures')}")
    task = response["tasks"][0]["taskArn"]
    print(f"Migration task started: {task}", flush=True)
    try:
        ecs.get_waiter("tasks_stopped").wait(cluster=cluster, tasks=[task], WaiterConfig={"Delay": 6, "MaxAttempts": 100})
    except Exception:
        ecs.stop_task(cluster=cluster, task=task, reason="Migration deployment wait exceeded or was interrupted")
        raise
    result = ecs.describe_tasks(cluster=cluster, tasks=[task])["tasks"][0]
    api_result = next((container for container in result["containers"] if container["name"] == "api"), {})
    if api_result.get("exitCode") != 0:
        raise RuntimeError(f"Migration failed. See task logs. Stop reason: {result.get('stoppedReason', 'unknown')}")
    target = ecs.register_task_definition(**definition)["taskDefinition"]["taskDefinitionArn"]
    print(f"Previous task definition (rollback target): {previous}", flush=True)
    ecs.update_service(cluster=cluster, service=service_name, taskDefinition=target, desiredCount=max(desired_count, service["desiredCount"]), enableExecuteCommand=True)
    ecs.get_waiter("services_stable").wait(cluster=cluster, services=[service_name], WaiterConfig={"Delay": 15, "MaxAttempts": 80})
    final = ecs.describe_services(cluster=cluster, services=[service_name])["services"][0]
    primary = next((item for item in final.get("deployments", []) if item["status"] == "PRIMARY"), {})
    if final["taskDefinition"] != target or primary.get("rolloutState") != "COMPLETED":
        raise RuntimeError("Deployment did not complete on the requested image; the circuit breaker may have rolled it back.")
    print(f"Deployment succeeded: {target}", flush=True)
    return target


if __name__ == "__main__":
    import boto3
    parser = argparse.ArgumentParser()
    parser.add_argument("--api-image", required=True)
    parser.add_argument("--web-image", required=True)
    args = parser.parse_args()
    if "@sha256:" not in args.api_image or "@sha256:" not in args.web_image:
        parser.error("Pass immutable image digests, not mutable tags.")
    deploy(boto3.client("ecs"), os.environ["ECS_CLUSTER"], os.environ["ECS_SERVICE"], args.api_image, args.web_image, int(os.getenv("ECS_DESIRED_COUNT", "2")))
