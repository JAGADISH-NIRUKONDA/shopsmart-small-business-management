# ShopSmart Small Business Management

A full-stack SaaS-based small business management platform designed to simplify retail operations through inventory management, POS billing, sales tracking, purchase management, customer management, employee management, and business analytics.

## Architecture

- **Frontend (`client/`)**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Axios
- **Backend (`server/`)**: Node.js, Express 5, TypeScript, Mongoose (MongoDB), Zod, `bcryptjs`, `jsonwebtoken`

## Prerequisites

- Node.js >= 18
- npm
- MongoDB instance (local or hosted)

## Installation

Install dependencies for both workspaces:

```bash
npm --prefix server install
npm --prefix client install
```

## Environment Configuration

`.env` files are excluded from Git via `.gitignore`.

### Backend (`server/.env`)

```env
PORT=5000
MONGODB_URI=mongodb://localhost:27017/shopsmart
CLIENT_ORIGIN=http://localhost:5173
JWT_SECRET=<your-strong-secret>
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_SECRET=<your-refresh-secret>
JWT_REFRESH_EXPIRES_DAYS=7
```

### Frontend (`client/.env`)

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

## Running the Application

### Development

```bash
# Start backend dev server (http://localhost:5000)
npm --prefix server run dev

# Start frontend dev server (http://localhost:5173)
npm --prefix client run dev
```

### Production Build

```bash
npm --prefix server run build
npm --prefix client run build
```

## Authentication & API Endpoints

Protected endpoints require `Authorization: Bearer <accessToken>` and role-based access where specified.

### Health
- `GET /api/health` — Backend health check

### Authentication (`/api/auth`)
- `POST /api/auth/register` — Register `SHOP_OWNER`, `EMPLOYEE`, or `CUSTOMER` (`SUPER_ADMIN` blocked)
- `POST /api/auth/login` — Authenticate user and issue JWT access token + refresh token
- `POST /api/auth/refresh` — Rotate refresh token and issue a new access token
- `POST /api/auth/logout` — Revoke active refresh token(s) (authenticated)
- `POST /api/auth/forgot-password` — Generate single-use password reset token hash
- `POST /api/auth/reset-password` — Reset password using reset token
- `GET /api/auth/profile` — Get authenticated user's profile
- `PATCH /api/auth/profile` — Update authenticated user's `name` / `phone`
- `PATCH /api/auth/change-password` — Change authenticated user's password

### Super Admin (`/api/admin`, `SUPER_ADMIN` role required)
- `GET /api/admin/users` — Paginated user listing with `role` and `isActive` filters
- `PATCH /api/admin/users/:userId/status` — Activate or deactivate a user
- `PATCH /api/admin/users/:userId/role` — Update a user's role and permissions
- `GET /api/admin/roles` — List all roles and `ROLE_PERMISSIONS`
- `GET /api/admin/settings` — Get platform settings (auto-creates defaults if missing)
- `PATCH /api/admin/settings` — Update platform settings
- `PATCH /api/admin/subscriptions/:subscriptionId/status` — Update subscription status

## Verification & Testing

```bash
# Backend TypeScript typecheck
npm --prefix server run typecheck

# Backend unit & API tests
.\server\node_modules\.bin\tsx.cmd --test server\src\models\User.test.ts server\src\models\Category.test.ts server\src\models\Product.test.ts server\src\middleware\auth.test.ts server\src\routes\auth.test.ts server\src\utils\jwt.test.ts

# Frontend TypeScript check & production build
npm --prefix client run build
```
