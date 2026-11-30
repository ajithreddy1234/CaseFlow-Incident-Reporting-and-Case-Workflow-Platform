#!/usr/bin/env bash
set -euo pipefail

parameters=$(jq -nc --arg api "$API_IMAGE" --arg web "$WEB_IMAGE" '{ApiImage:[$api],WebImage:[$web]}')
command_id=$(aws ssm send-command \
  --instance-ids "$EC2_INSTANCE_ID" --document-name "$EC2_SSM_DOCUMENT" \
  --parameters "$parameters" --timeout-seconds 90 --query 'Command.CommandId' --output text)
echo "SSM command: $command_id"
invocation=(--command-id "$command_id" --instance-id "$EC2_INSTANCE_ID")

# SSM is eventually consistent, so the invocation may not be visible immediately.
for ((check = 0; check < 90; check++)); do
  if result=$(aws ssm get-command-invocation "${invocation[@]}" --output json 2>&1); then
    status=$(jq -r .Status <<< "$result")
    case "$status" in
      Success)
        jq -r .StandardOutputContent <<< "$result"
        exit 0
        ;;
      Pending|InProgress|Delayed|Cancelling) ;;
      *)
        jq '{Status,StatusDetails,StandardOutputContent,StandardErrorContent}' <<< "$result"
        exit 1
        ;;
    esac
  elif [[ $result != *InvocationDoesNotExist* ]]; then
    printf '%s\n' "$result" >&2
    exit 1
  fi
  sleep 10
done
echo "Timed out waiting for SSM command $command_id. Check Run Command before retrying." >&2
exit 1
