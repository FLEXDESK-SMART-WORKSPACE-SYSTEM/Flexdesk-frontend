# FLEXDESK Frontend

Frontend for the FLEXDESK smart workspace booking POC. It is a Vite single-page application connected to the FastAPI backend.

## Requirements

- Node.js 18+
- npm
- FLEXDESK backend running on port `8002`

## Install

From the project directory:

```powershell
npm install
```

## Environment

The frontend `.env` points to the backend API:

```env
VITE_API_URL=http://127.0.0.1:8002/api/v1
```

Restart Vite after changing `.env` because Vite reads environment variables when it starts.

## Run the frontend

```powershell
cd .\Flexdesk-frontend
npm run dev
```

Open the URL printed by Vite, usually `http://localhost:5174/`.

## Login

Sign in with your 5-digit employee ID and password or use Microsoft sign-in when Entra ID is configured in the backend.

## Frontend workflow

1. Sign in.
2. Start a new booking.
3. Select a location, floor, bay, and workspace type.
4. Select a date and workspace from the floor map.
5. Book the workspace.
6. Open My bookings to view server-saved bookings and cancel an upcoming booking.

My Bookings loads the signed-in employee's records from the backend API and resolves
workspace names and office locations from the location hierarchy. Map-created bookings
therefore appear in the same list. Older browser-only bookings are not imported
automatically; they remain available in the personal data export.

The map booking flow saves requested lunch and snacks with every selected booking. My Bookings displays these add-ons. Employees can set preferred workspace type, location, facilities, and quiet preference from My Bookings; the recommender uses those saved preferences to rank suggestions. The same page includes an authenticated password-change form that requires the current password and signs out other active sessions. Forgotten-password resets still require an administrator.

Employees can save a preferred location from **Workspace booking → My preference**. New booking searches preselect that location; changing it in a booking changes only that booking, not the saved preference.

My Bookings also offers an optional satisfaction survey. It requires explicit consent, asks only fixed-choice questions, allows one response per employee, and does not affect access. The response is linked to the account to prevent duplicates; administrators can see only aggregates, which are withheld until at least five responses exist. Responses cannot be edited or withdrawn independently, but are included in account exports, removed on account deletion, and purged after one year. This enables collecting feedback but does not mean a user study has been conducted or that satisfaction has been established. Real participants and responses are still required.

If the training-room shortcut cannot load its locations, use **Retry training-room locations** below the selector; it re-requests the hierarchy rather than requiring a full page refresh.

## Data provenance and prototype boundaries

The 24 office locations and workspace inventory come from the project's seeded sample catalog; they are not a live building inventory or occupancy feed. Availability indicates whether a matching FLEXDESK booking record conflicts with the requested time and does not confirm whether someone is physically using a space. The floor map is illustrative, is not an architectural or fire-safety drawing, and may not map one-to-one to catalog records. The confirmation view identifies the backend workspace record ID that the reservation uses.

Admin validation labels its history as representative synthetic data and keeps `production_ready` false. The displayed booking/date counts are calculated from the current validation window and can vary as records and dates change. Forecasts and validation scores are prototype results, not evidence of operational accuracy.

## Production build

```powershell
npm run build
```
