Act as a senior full-stack software architect and developer with 15+ years of experience in enterprise SaaS applications.

Develop the complete Solar STC Management Platform for the Australian market using the attached BRD and UI/UX designs.

TECHNOLOGY STACK
- Super Admin: React.js + Vite + TypeScript
- Company Admin: React.js + Vite + TypeScript
- Mobile App: Flutter (Android & iOS)
- Backend: Node.js + NestJS
- Database: PostgreSQL
- Styling: Tailwind CSS
- Storage: AWS S3
- API: REST API with Swagger documentation

PROJECT STRUCTURE
/super-admin
/company-admin
/mobile-app
/backend
/database
/docs

DEVELOPMENT INSTRUCTIONS

1. Carefully analyse the complete BRD and all 132 UI/UX screens before development.

2. Follow the provided designs consistently, including colours, typography, spacing, icons and responsive layouts.

3. Implement multi-tenant SaaS architecture with strict company-level data isolation and dynamic role-based permissions.

4. Only Super Admin can create global tasks, manage equipment catalogues, subscription plans and STC pricing.

5. Company Admin can create jobs, manage users, assign tasks, review evidence and request resubmissions.

6. Implement GPS tracking at capture, timestamps, distance verification, camera-only evidence, barcode scanning, digital signatures and offline synchronisation.

7. Implement configurable STC calculations, payment gateway, invoicing, notifications and PDF reports. Never hardcode unverified regulatory formulas.

8. Connect every screen to functional APIs and PostgreSQL. Avoid hardcoded business data, incomplete buttons and placeholder functionality.

9. Implement reusable components, clean architecture, proper validation, error handling, security, audit logs and automated testing.

10. Maintain a DEVELOPMENT_PROGRESS.md file tracking every module, screen, API and pending requirement.

DEVELOPMENT SEQUENCE

Phase 1: Architecture, database schema and authentication.
Phase 2: Super Admin Panel.
Phase 3: Company Admin Panel.
Phase 4: Flutter Mobile Application.
Phase 5: Payments, integrations and reports.
Phase 6: Testing, optimisation and deployment documentation.

Review and test each module before proceeding. Continue development systematically without skipping any BRD requirement.

Deliver production-ready, scalable, secure and maintainable source code with database migrations, environment configuration, API documentation and deployment instructions.

Start by analysing the attached files, preparing the implementation plan and then begin Phase 1 development.
