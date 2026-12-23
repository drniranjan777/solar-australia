# Amazon S3 for photos and documents

The code is ready: `STORAGE_DRIVER=s3` moves every file to a private S3 bucket. No separate image API is needed. The field app
and Company Admin ask the Solara API for a short-lived signed link and send the file straight to the bucket.
Until S3 is set up, files stay on the server's own disk (`STORAGE_DRIVER=local`).

S3 is a paid service. Check the current prices on the AWS website and set a budget alert before switching.

## How images are compressed

| Where | What happens |
| --- | --- |
| Field app camera | The camera saves a full-resolution JPEG at quality 80. This is the original: hashed at capture, never changed (BRD p9, p14) |
| Server, after upload | Preview (longest side 2048 px) and thumbnail (1000 px), upright and without metadata. Screens use the preview, evidence packs the thumbnail |
| Company Admin: job documents, credentials | JPEG, PNG and WebP over 400 KB become a JPEG of at most 2560 px (quality 85) before upload. PDFs are not changed |
| Super Admin: product images | Same as Company Admin |

Not compressed: company logos, signatures, and images picked as job documents in the field app.
HEIC originals get no preview.

## 1. AWS account (owner)

1. Create the bucket in **Asia Pacific (Sydney) `ap-southeast-2`** (BRD p14: Australian region). Keep "Block all public access" on,
   encryption SSE-S3, and turn versioning on.
2. Bucket > Permissions > CORS:

```json
[
  {
    "AllowedOrigins": ["https://company.solarabridge.com", "https://superadmin.solarabridge.com"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["content-type", "x-amz-checksum-sha256", "x-amz-server-side-encryption"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3000
  }
]
```

3. Bucket > Management: add a lifecycle rule that aborts incomplete multipart uploads after 2 days.
4. IAM: create a user without console access, with only this policy (replace `BUCKET`), and create one access key for it:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject", "s3:ListMultipartUploadParts", "s3:AbortMultipartUpload"],
      "Resource": ["arn:aws:s3:::BUCKET/companies/*", "arn:aws:s3:::BUCKET/platform/*"]
    },
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::BUCKET" }
  ]
}
```

5. Billing > Budgets: create a monthly budget with email alerts.

## 2. Server

Copy the existing files first. The switch does not move them, and old photos would otherwise be missing.

1. Stop `solara-api` and `solara-worker` so that no file changes during the copy.
2. Copy the contents of `STORAGE_LOCAL_DIR` to the root of the bucket, keeping the paths (`companies/...`, `platform/...`) and
   leaving out `.multipart` and the local `*.meta.json` files:
   `aws s3 sync <STORAGE_LOCAL_DIR> s3://BUCKET --exclude ".multipart/*" --exclude "*.meta.json"`.
   Compare the number of files (without `*.meta.json`). Keep the local copy.
3. In the backend environment file:

```
STORAGE_DRIVER=s3
S3_BUCKET=BUCKET
S3_REGION=ap-southeast-2
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
```

4. Start both services. The owner types the keys on the server; they never go into git or a chat.

## 3. Check

1. Open an old photo in Company Admin.
2. Upload a document in Company Admin, and take a photo in the field app. Both must appear in the bucket under `companies/`.
3. Opening an object's plain S3 address without a signature must be refused.

To go back, set `STORAGE_DRIVER=local`. Files added while S3 was on must first be copied back.
