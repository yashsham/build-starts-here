# Privacy & Data Protection — EDXSO School Influencer Intelligence

## 1. Data Collected

### User Account Data
| Data Element | Source | Purpose | Retention |
|--------------|--------|---------|-----------|
| Email address | User registration | Account authentication, notifications | Until account deletion |
| Password hash (bcrypt) | User registration | Secure authentication | Until account deletion |
| Workspace ID | Generated on signup | Data isolation, multi-tenancy | Until account deletion |
| Supabase Auth session tokens | Supabase Auth | Session management | Per Supabase policy (1 hour access, 24 hour refresh) |

### Discovery Data
| Data Element | Source | Purpose | Retention |
|--------------|--------|---------|-----------|
| Search phrases | User input | Discovery execution, history | 365 days (configurable) |
| Discovered posts | Provider APIs / user upload | School-ecosystem professional identification | 365 days |
| Commenter profiles | Provider APIs / user upload | Professional profile deduplication | Until all referencing runs deleted |
| Post-commenter relationships | Extraction pipeline | Traceability, evidence chain | 365 days |
| AI profile analyses | LLM processing | School-ecosystem relevance assessment | 365 days |
| Relevance scores | Scoring engine | Ranking, outreach prioritization | 365 days |
| Export records | User request | Audit trail, download history | 90 days |

### Data NOT Collected
- ❌ Personal contact information (phone, private email, address)
- ❌ Sensitive personal attributes (race, religion, health, political views)
- ❌ Private messages or non-public communications
- ❌ Unrelated profile information outside school-ecosystem scope
- ❌ Raw provider payloads without clear purpose
- ❌ LinkedIn session cookies or authentication tokens
- ❌ Any data not directly supporting school-network discovery

## 2. Data Sources

| Source Type | Description | Data Flow |
|-------------|-------------|-----------|
| **Demo Dataset** | Pre-labelled synthetic data for evaluation | Loaded in-memory, never persisted to database |
| **User Upload** | CSV/JSON files provided by user | Parsed, validated, stored with user attribution |
| **Manual URLs** | LinkedIn post URLs provided by user | Reference only, no automated retrieval |
| **Licensed Provider** | Contracted data provider with API access | Server-side retrieval via provider API, user-scoped |

## 3. Purpose of Processing

1. **School-ecosystem professional discovery** — Identify former principals, trust CEOs, curriculum chairs, and education consultants through their participation in relevant LinkedIn discussions
2. **Traceable outreach targeting** — Provide verifiable post-to-person links so outreach is evidence-based
3. **AI-assisted relevance ranking** — Score profiles by school decision-maker relevance using explainable AI
4. **Export for CRM integration** — Allow users to download validated datasets for their outreach workflows

## 4. Legal Basis (GDPR Article 6)

| Processing Activity | Lawful Basis |
|---------------------|--------------|
| User authentication | Contract (Article 6(1)(b)) |
| Discovery execution | Legitimate interest (Article 6(1)(f)) — B2B outreach preparation |
| Profile analysis | Legitimate interest (Article 6(1)(f)) — Professional relevance assessment |
| Data export | Contract (Article 6(1)(b)) — User-requested functionality |

**Note**: This application does not claim regulatory compliance merely because these controls exist. Users must conduct their own DPIA and ensure compliance with applicable laws (GDPR, CCPA, LinkedIn ToS, etc.).

## 5. Retention Periods

| Data Category | Default Retention | Configurable |
|---------------|-------------------|--------------|
| Discovery runs | 365 days | Yes (via `EDXSO_RETENTION_DAYS`) |
| Posts & relationships | 365 days (cascaded from run) | Yes |
| Commenter profiles | Until all referencing runs deleted | No (protected by FK RESTRICT) |
| AI analyses & scores | 365 days | Yes |
| Export records | 90 days | Yes |
| User accounts | Until explicit deletion request | No |

## 6. Deletion Procedures

### User-Initiated Deletion
1. User requests account deletion via Settings → Delete Account
2. System queues deletion job (async)
3. Deletes all user-owned discovery runs (cascades to posts, analyses, scores, exports)
4. Preserves commenter profiles shared with other users (FK RESTRICT)
5. Anonymizes export records (removes `requested_by`, keeps metadata)
6. Revokes Supabase Auth session
7. Sends confirmation email

### Automatic Retention Cleanup
- Scheduled job runs daily via `public.edxso_retention_cleanup(p_retention_days DEFAULT 365)`
- Deletes runs older than retention period
- Respects foreign key dependencies
- Logs deleted run IDs for audit

### Provider Data Deletion
- Licensed provider data subject to provider's retention policy
- User uploads deleted on user request
- Demo data never persisted

## 7. Export Behavior

### Data Included in Exports
- Posts (with source attribution)
- Commenter profiles (professional fields only)
- Post-commenter relationships (complete traceability)
- AI analyses (assessment, indicators, evidence)
- Relevance scores (breakdown, explanation)

### Data Excluded from Exports
- Raw provider payloads
- Internal system IDs not relevant to user
- Other users' data (enforced by RLS)
- Authentication tokens or session data

### Export Security
- Exports require authenticated session
- Download URLs are single-use, time-limited (1 hour)
- Export metadata logged without profile content
- CSV/JSON formats with formula injection protection

## 8. Access Permissions

| Role | Discovery Runs | Commenter Profiles | Exports | Admin |
|------|----------------|-------------------|---------|-------|
| Owner (creator) | Full CRUD | Read (via runs) | Create, read, download | No |
| Other authenticated users | No access | No access | No access | No |
| Service role (server) | Full access | Full access | Full access | Yes |
| Anonymous | No access | No access | No access | No |

### Row-Level Security
All user-owned tables have RLS enabled:
- `discovery_runs` — `user_id = auth.uid()`
- `discovered_posts` — via run ownership
- `commenter_profiles` — via relationship ownership
- `post_commenter_relationships` — via post ownership
- `profile_analyses` — via run + commenter ownership
- `relevance_scores` — via run + commenter ownership
- `export_records` — via run ownership + `requested_by = auth.uid()`

### Cross-User Access Prevention
- Service-role key never exposed to browser
- All API endpoints verify ownership before data access
- Frontend never supplies user IDs — derived from JWT
- IDOR attempts blocked by RLS + application-layer checks

## 9. Security Controls

| Control | Implementation |
|---------|----------------|
| Authentication | Supabase Auth (email/password, JWT) |
| Session management | HttpOnly secure cookies, auto-refresh |
| Password security | bcrypt (handled by Supabase) |
| API authorization | JWT validation + ownership middleware |
| Rate limiting | Per-endpoint (discovery: 10/min, export: 5/hour) |
| Input validation | Zod schemas on all endpoints |
| CORS | Restricted to configured origins |
| File uploads | Size limit 10MB, type validation (CSV/JSON only) |
| Error handling | No stack traces in production responses |

## 10. Applicable Requirements

| Regulation/Standard | Applicability | Status |
|---------------------|---------------|--------|
| GDPR | EU users, B2B processing | Documented basis, controls implemented |
| CCPA/CPRA | California users | Opt-out not required (B2B), deletion supported |
| LinkedIn ToS | Data source compliance | No scraping, user-supplied/demo only |
| ePrivacy Directive | Cookies/sessions | Essential cookies only, no tracking |
| ISO 27001 | Security framework | Controls mapped, not certified |

## 11. Unresolved Risks & Limitations

1. **Licensed provider data** — Subject to provider's own privacy policy; users must review separately
2. **Demo data** — Synthetic only, but could be confused with real data if UI not clear
3. **Export portability** — Downloaded files leave application security boundary
4. **Shared profiles** — Commenter profiles shared across runs in same workspace; deletion of one run preserves profile
5. **Supabase Auth dependency** — Relies on third-party auth provider availability
4. **No MFA** — Currently email/password only; MFA planned for future release

## 12. Contact

For privacy inquiries, data subject requests, or security concerns:
- Email: privacy@edxso.example.com
- Data Protection Officer: [Not appointed — below threshold]

---

**Last Updated**: 2026-12-02  
**Version**: 1.0  
**Review Cycle**: Quarterly