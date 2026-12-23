# Environment variables (Vercel → Project → Settings → Environment Variables)

| Name | Required | Purpose |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | **Yes** | Service-account JSON (raw or base64) for project `elite-customs-os`. Used by `/api/createOrder` and `/api/comms`. Never commit it, never paste it in chat. |
| `FIREBASE_PROJECT_ID` | No | Defaults to `elite-customs-os`. The functions refuse a service account from any other project. |
| `SMS_MODE` | No | `dry_run` (default: records messages, sends nothing), `sandbox` (Africa's Talking test env), or `live`. |
| `AT_USERNAME` | For sandbox/live | Africa's Talking application username (`sandbox` for the sandbox). |
| `AT_API_KEY` | For sandbox/live | Africa's Talking API key. |
| `AT_SENDER_ID` | No | Approved alphanumeric sender ID or shortcode. Alphanumeric IDs are one-way: customers cannot reply STOP to them. |
| `COMMS_WEBHOOK_SECRET` | For callbacks | Long random string; appended as `?secret=` to the callback URLs below. |

If `SMS_MODE=live` and credentials are missing, sends fail visibly with `sms_not_configured`. Nothing is ever shown as sent unless the provider accepted it.

## Africa's Talking dashboard (manual)
1. Create/verify account, top up SMS credit, request a sender ID (Kenya sender IDs need registration with the carrier/provider).
2. SMS → Callback URLs:
   - Delivery reports: `https://YOUR-DOMAIN/api/comms-webhook?type=dlr&secret=COMMS_WEBHOOK_SECRET`
   - Incoming messages: `https://YOUR-DOMAIN/api/comms-webhook?type=inbound&secret=COMMS_WEBHOOK_SECRET` (needs a shortcode/number that can receive replies)
3. Test in `sandbox` first, then switch `SMS_MODE=live` and redeploy.

## Consent (Kenya Data Protection Act)
Promotional SMS only goes to customers recorded as **opted in**. Contacts synced from orders start as *unknown* and are not eligible until you record consent (and how it was given). Opt-outs are permanent unless you explicitly override them. Have your lawyer confirm your consent wording. This is not legal advice.
