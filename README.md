# ITU Campus Connect

A local-first campus event booking, payment-review, and one-time pass system for the ITU Barki Road campus.

## Start it

```powershell
node server.js
```

Open [http://localhost:4173](http://localhost:4173).

## Demo campus-admin account

- Email: `admin@itu.edu.pk`
- Password: `Campus@2026!`

Student accounts must use an `@itu.edu.pk` address. Data is stored locally at `data/campus-connect.json` after the first start.

## Included security model

- Passwords are salted and scrypt-hashed.
- Sessions use random 256-bit bearer tokens and expire in 24 hours.
- Passes are HMAC-protected on the local server and can only be checked by an authenticated campus administrator.
- A pass can be accepted exactly once; subsequent scans are rejected and show the original time of entry.
- Screenshots are validated as image data and requests are size-limited.

Before an institutional deployment, set a unique `ITU_PASS_SECRET`, use HTTPS, and replace the local JSON storage with an encrypted, backed-up university-managed database.
