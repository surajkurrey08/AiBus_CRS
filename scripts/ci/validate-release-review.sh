#!/usr/bin/env bash
set -Eeuo pipefail
[[ ${RELEASE_DEPLOY_CONFIRMATION:-} == DEPLOY ]] || { echo 'Type DEPLOY exactly to authorize the candidate release.' >&2; exit 1; }
[[ ${RELEASE_REVIEW_REFERENCE:-} =~ ^[a-zA-Z0-9][a-zA-Z0-9._:/-]{2,199}$ ]] || { echo 'Provide a valid deployment run reference (3-200 characters).' >&2; exit 1; }
