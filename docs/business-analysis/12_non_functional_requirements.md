# Non-Functional Requirements

## Performance
| Requirement | Source | Target |
|---|---|---|
| Mobile application performance | 01 §6, 03 §6 | Customer App and Field Operations App must provide responsive performance on supported iOS and Android devices, including under weak network conditions |
| Image upload/compression | 03 §6 | Compressed without losing documentation value |
| 3D model loading | 01 §6 | Mobile-supported; 2D/image fallback |
| API response and retry behavior | 03 §6 | Clear status, no false success; online retry with server confirmation |

## Availability
| Requirement | Source | Target |
|---|---|---|
| System uptime | Not specified | Needs clarification (owner approval required) |
| Online-only availability | CF-01 (APPROVED — PROVISIONAL) | Active internet connection required for all backend-dependent operations; no offline mode |
| Connectivity behavior | CF-01 (APPROVED — PROVISIONAL) | Block operation, clear connectivity error, no false success, retry after reconnect, server result confirmed |
| MinIO/Redis/PostgreSQL | Shared platform | Docker Compose managed |

## Usability
| Requirement | Source | Target |
|---|---|---|
| Arabic/English, RTL/LTR | 01 §6, 03 §6 | Full bilingual support |
| Mobile-only applications, large buttons | 01 §6, 03 §6 | Customer App and Field Operations App are dedicated Android/iOS applications only; Company ERP is web-only; mobile interfaces must minimize steps |
| Accessibility | 01 §6 | Per WCAG (level not specified) |
| Clear states (loading, empty, error) | 01 §6 | Skeleton, empty, error messages |
| Sync status | 03 §6 | Explicit, no false success |

## Security
| Requirement | Source | Target |
|---|---|---|
| Server-side auth every request | All §shared | Mandatory |
| IDOR prevention | All §shared | Verify ownership |
| Rate limiting | All §shared | All endpoints |
| TLS in transit | All §shared | Required |
| Audit log sensitive ops | All §shared | Required |
| Maker-checker | 02 §5 | Sensitive operations |
| Signed URLs for files | All §shared | Short-lived |

## Compliance
| Requirement | Source | Target |
|---|---|---|
| Egyptian e-invoicing | 02 §4 | Approved provider + tax advisor review |
| Data residency | Not specified | Needs clarification |
| Retention periods | Not specified | Needs clarification |

## Scalability
| Requirement | Source | Target |
|---|---|---|
| Concurrent users | Not specified | Needs clarification |
| Project/unit growth | Not specified | Needs clarification |
| File storage growth | Not specified | Needs clarification |

## Maintainability
| Requirement | Source | Target |
|---|---|---|
| API versioning | All §shared | Documented contracts |
| Shared platform changes | All §shared | No per-app DB/identity |
| Bounded context preservation | All §shared | No re-splitting without review |



## Platform Compatibility

| Requirement | Source | Target |
|---|---|---|
| Customer App platform support | Owner product direction | Android and iOS mobile applications only |
| Field Operations platform support | Owner product direction | Android and iOS mobile applications only |
| Company ERP platform support | Owner product direction | Web application only |
| Mobile store distribution | Owner product direction | Customer App and Field Operations App distributed through Google Play Store and Apple App Store |
| Mobile OS compatibility | Technical requirement | Supported OS versions and device compatibility matrix must be defined and verified before release |