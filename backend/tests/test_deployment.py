import importlib.util
from pathlib import Path
from unittest.mock import Mock

import pytest

spec = importlib.util.spec_from_file_location("deploy_ecs", Path(__file__).resolve().parents[2] / "scripts" / "deploy_ecs.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def fake_ecs(exit_code=0, rollback=False):
    ecs = Mock()
    service = {"taskDefinition": "previous", "desiredCount": 2, "networkConfiguration": {"awsvpcConfiguration": {"subnets": ["private-subnet"], "securityGroups": ["app-sg"], "assignPublicIp": "DISABLED"}}}
    final = {"taskDefinition": "previous" if rollback else "new", "deployments": [{"status": "PRIMARY", "rolloutState": "COMPLETED"}]}
    ecs.describe_services.side_effect = [{"services": [service]}, {"services": [final]}]
    ecs.describe_task_definition.return_value = {"taskDefinition": {"family": "caseflow-app", "revision": 1, "status": "ACTIVE", "containerDefinitions": [{"name": "api", "image": "old-api", "healthCheck": {"command": ["check"]}}, {"name": "web", "image": "old-web"}]}}
    ecs.register_task_definition.side_effect = [{"taskDefinition": {"taskDefinitionArn": "migration"}}, {"taskDefinition": {"taskDefinitionArn": "new"}}]
    ecs.run_task.return_value = {"tasks": [{"taskArn": "migration-task"}]}
    ecs.describe_tasks.return_value = {"tasks": [{"containers": [{"name": "api", "exitCode": exit_code}]}]}
    return ecs


def test_deploy_runs_migrations_before_updating_service():
    ecs = fake_ecs()
    assert module.deploy(ecs, "cluster", "service", "api@sha256:123", "web@sha256:456", 2) == "new"
    migration = ecs.register_task_definition.call_args_list[0].kwargs
    assert [container["name"] for container in migration["containerDefinitions"]] == ["api"]
    assert "migrate --noinput" in migration["containerDefinitions"][0]["command"][2]
    assert "revision" not in migration and "status" not in migration
    ecs.update_service.assert_called_once()
    assert ecs.update_service.call_args.kwargs["taskDefinition"] == "new"


def test_failed_migration_never_updates_live_service():
    ecs = fake_ecs(exit_code=1)
    with pytest.raises(RuntimeError, match="Migration failed"):
        module.deploy(ecs, "cluster", "service", "api", "web", 2)
    ecs.update_service.assert_not_called()


def test_automatic_rollback_is_reported_as_deployment_failure():
    ecs = fake_ecs(rollback=True)
    with pytest.raises(RuntimeError, match="rolled it back"):
        module.deploy(ecs, "cluster", "service", "api", "web", 2)


def test_migration_launch_failure_never_updates_live_service():
    ecs = fake_ecs()
    ecs.run_task.return_value = {"failures": [{"reason": "capacity unavailable"}]}
    with pytest.raises(RuntimeError, match="could not start"):
        module.deploy(ecs, "cluster", "service", "api", "web", 2)
    ecs.update_service.assert_not_called()
