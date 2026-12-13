# Privacy engineering notes

Technical companion to the Privacy Notice (`/privacy`). For legal review; not legal advice.

## Personal information held

| Data | Table / column | Special information (POPIA s26)? | Visible to |
|---|---|---|---|
| Email, phone, username | `users` | No | Member, admins |
| Name, age, gender, location, profession, education, height, nationality, languages, marital status, bio | `users` | No | Other seekers unless hidden; admins |
| Prayer frequency, dietary habits | `users` | **Yes, may reveal religious belief** | As above; optional, hideable, never searched when hidden |
| Photo | `profile_photos` | Biometric-adjacent | Blurred until mutual consent; admins |
| Family links | `parent_child_links` | No | The two linked members; admins |
| Connections, messages | `connections`, `messages` | Possibly (content) | Participants per room rules; admins (audited) |
| Saves, passes, notes, blocks | `profile_reactions`, `user_blocks` | No | The member only (admins via database only) |
| Consent | `users.terms_version`, `terms_accepted_at` + audit `TERMS_ACCEPTED` | — | Member, admins |
| Security log | `audit_logs` (append-only) | No | Admins |

## Retention on deletion

| Data | On account deletion |
|---|---|
| Profile fields, email, phone, username, password hash, Firebase UID | Overwritten immediately |
| Photo, messages sent, saves/passes/notes (both directions), blocks, family links, invites, auth tokens | Deleted immediately |
| Live connections | Closed (`ACCOUNT_DELETED`); the other member keeps the record that a conversation ended |
| User row | Kept as an anonymous tombstone (id only), because the append-only audit log references it |
| Audit entries, reports by or about the member | Kept without profile details — **retention period: owner/legal decision** |

## Data subject requests

| Right | How |
|---|---|
| Access (s23) | Account & privacy → Download my data (JSON) |
| Correction (s24) | Profile page |
| Deletion (s24) | Account & privacy → Delete my account |
| Objection / withdraw consent | Hide or clear a field; delete the account |

## Operators and cross-border transfer

Vercel (hosting, US/global), Neon (database, `eu-west-2` London per deployment notes), Google Firebase
(authentication), Resend (email, once enabled). Data is stored outside South Africa, so a section 72 basis is
needed (adequate-protection jurisdiction or binding agreement): **legal to confirm**.

## Security compromise (s22)

If personal information may have been accessed without authorisation: contain (rotate `JWT_SECRET`, which
signs everyone out; rotate the database password), assess scope from Vercel logs and the audit log, notify the
Information Regulator and affected members as soon as reasonably possible, and record the incident.
