#!/usr/bin/env bash
set -euo pipefail

# Deploy Falcon public playable demo to Google Cloud Run.
# Explicitly pins the personal GCP account and project so active gcloud
# work configurations are never modified.

GCP_ACCOUNT="${GCP_ACCOUNT:-danalexanderc@gmail.com}"
GCP_PROJECT="${GCP_PROJECT:-bis-studio-515917}"
GCP_REGION="${GCP_REGION:-us-central1}"
SERVICE_NAME="${SERVICE_NAME:-falcon}"

echo "Deploying ${SERVICE_NAME} to Cloud Run..."
echo "  Account: ${GCP_ACCOUNT}"
echo "  Project: ${GCP_PROJECT}"
echo "  Region:  ${GCP_REGION}"

gcloud run deploy "${SERVICE_NAME}" \
  --source . \
  --account="${GCP_ACCOUNT}" \
  --project="${GCP_PROJECT}" \
  --region="${GCP_REGION}" \
  --allow-unauthenticated \
  --port=8080 \
  --memory=256Mi \
  --cpu=1 \
  --min-instances=0 \
  --max-instances=10
