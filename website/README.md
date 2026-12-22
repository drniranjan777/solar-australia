# SolaraBridge website

Public site: marketing pages, sign-in, password reset and company sign-up. React, Vite, Tailwind; port 5175.

```
npm run dev:api        # API on 3000
npm run dev:website    # http://localhost:5175, proxies /api to the API
npm run test -w website
npm run build -w website
```

- `src/pages` one file per page, `src/pages/home` the home sections, `src/components` shared layout and fields, `src/app/api.ts` the API calls.
- Colours, fonts and text sizes are tokens in `src/styles/site.css`. Navy and orange are the logo's exact values.
- The site never holds a session. Sign-in gets a one-time code from the API and opens Company Admin with it.
- Emailed links open `/login/link`, `/reset-password` and `/sign-up/confirm`. The API builds them from `COMPANY_ADMIN_URL`: Company Admin's host serves the account pages (`src/account`, loaded by `company-admin/src/main.tsx`), and the website forwards its old addresses there. To read them locally, run the API with `MAIL_DRIVER=file` (`backend/.data/mail`).
- Super Admin settings under `website.*` turn sign-up and public prices on or off. `platform.supportEmail` shows on the contact page. Privacy and terms come from the published documents.
- `ABR_GUID` in the API environment turns on "Find company" by ABN.

See `.env.example` for `VITE_API_URL`, only needed when the API is on another origin.
