# Simple CRM

Simple CRM with clear role separation between SELLER and MANAGER.

## Run locally

1. Install dependencies:

```bash
npm install
```

2. Start:

```bash
npm run dev
```

3. Open:

`http://localhost:3000/login`

## Demo users

- Seller: `seller@crm.local` / `123456`
- Manager: `manager@crm.local` / `123456`

## Implemented requirements

- Roles: `SELLER`, `MANAGER`
- Login identifies user role
- Seller:
  - create/edit leads
  - change lead status
  - view only own leads
- Manager:
  - dashboard with all leads
  - "Proposals Received" page with only `SEND_PROPOSAL` leads
- Lead statuses restricted to:
  - `NOT_QUALIFIED`
  - `HOT`
  - `WARM`
  - `SEND_PROPOSAL`
- Lead fields:
  - name, phone, organization, course, owner, status, notes
- Database:
  - `users.user_role`
  - lead linked to seller via `leads.owner_id`
