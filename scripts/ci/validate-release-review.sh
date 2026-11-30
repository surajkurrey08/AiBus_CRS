#!/usr/bin/env bash
set -Eeuo pipefail
[[ ${RELEASE_COMPATIBILITY_REVIEWED:-} == true ]] || { echo 'Backup/restore and schema compatibility review must be confirmed.' >&2; exit 1; }
[[ ${RELEASE_REVIEW_REFERENCE:-} =~ ^[a-zA-Z0-9][a-zA-Z0-9._:/-]{2,199}$ ]] || { echo 'Provide a valid backup/restore evidence or review ticket reference (3-200 characters).' >&2; exit 1; }
