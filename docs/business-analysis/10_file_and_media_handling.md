# File & Media Handling

## Storage
Source: All three specs §shared platform
- Object storage (MinIO/S3-compatible) for images, files, 3D models (GLB/GLTF).
- Metadata, permissions, versions retained.
- PostgreSQL references object storage keys.

## Access
- Short-lived signed URLs issued by backend after permission check.
- No direct object storage access from frontends.
- Access log (view/download) when needed.

## 3D Models
Source: 01 spec §3 My Property & 3D
- GLB/GLTF format.
- Elements linked to Room IDs.
- Mobile viewer with 2D/image fallback.

## Photos (Field Operations)
Source: 03 spec §3, §6
- Before/during/after capture with comment, date, user.
- Compression without losing documentation value; retain original when needed.
- Duplicate submission handling on retry (idempotency), not via offline sync.
- Record uploader, timestamp, task context.

## Documents
Source: 01/02 specs §3
- Contracts, quotes, drawings, amendments, reports, invoices, handover minutes, warranties.
- Versions and permissions.
- PDF download available.

## Constraints
- No inventory/warehouse document types (not applicable).
- File size limits not specified in source docs — needs clarification.
- Virus/malware scanning not specified — needs clarification.