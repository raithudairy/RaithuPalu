# Raithu Palu — GitHub Copilot Project Instructions

## Project context

Raithu Palu is an existing MERN-based dairy management application.

Frontend:
- React
- Vite
- React Router
- Tailwind CSS and existing CSS files
- Axios
- Recharts

Backend:
- Node.js
- Express
- MongoDB
- Mongoose
- JWT authentication

The application already has working features and established architecture.

## Primary objective

Redesign the existing frontend with a Natural Minimalist Dairy SaaS visual identity.

The design should communicate:
- Indian dairy farming
- Nature and sustainability
- Healthy buffaloes and grazing
- Fresh milk
- Trust and simplicity

## Design palette

- Forest green: #355E3B
- Sage green: #78966A
- Light leaf green: #DDE8D5
- Warm cream: #F7F5EC
- Earth beige: #E8E2D3
- White: #FFFFFF
- Natural charcoal: #292D27

Use natural colours consistently.

Use green for positive and success states, amber for warnings, and red for errors.

Avoid excessive gradients, neon colours, and generic corporate blue styling.

## Visual requirements

- Authentic Indian buffalo and dairy farm imagery.
- Clean typography and consistent spacing.
- Simple, attractive cards and data tables.
- Professional charts and dashboards.
- Collapsible admin sidebar and top header.
- Responsive desktop, tablet and mobile layouts.
- Consistent light and dark themes.
- Accessible contrast and visible focus states.

## Strict technical restrictions

This task is a frontend presentation redesign only.

NEVER modify:
- Backend source code.
- Database schemas or models.
- API endpoints.
- API request or response contracts.
- Authentication or authorization.
- React Router paths or route behavior.
- Business logic.
- Billing and payment calculations.
- Validation rules.
- Existing application features.

Do not replace real API data with mock data.

Do not introduce a new backend, database, authentication provider, or cloud service.

Do not replace the existing application architecture or rewrite the entire application.

## Working rules

1. Inspect existing source code before making changes.
2. Identify existing components, routes, styles and dependencies.
3. Explain the proposed changes before editing.
4. Work on one page or component at a time.
5. Reuse existing components and API integrations wherever possible.
6. Do not delete existing features.
7. Avoid unnecessary new dependencies.
8. Preserve the existing theme functionality.
9. Check ESLint and React hook rules.
10. Run production builds after meaningful changes.
11. Report every modified file and why it was modified.
12. Stop and ask for approval before making changes outside the frontend presentation layer.

## Git safety

Work only on the branch redesign/natural-dairy-ui.

Never switch branches, reset Git history, delete files, or commit changes without explicit user approval.

Never use destructive cleanup commands.

## Current implementation goal

Start by inspecting the existing frontend and preparing a redesign plan.

Do not modify source code until the user approves the plan.