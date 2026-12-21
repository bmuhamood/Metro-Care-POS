# JJ Fresh Backend

This is a Django REST Framework backend for the POS and inventory system.

## Features

- JWT authentication
- Admin and sales representative roles
- Branch-level data restrictions
- Product, category, supplier, customer management
- Per-branch stock quantities
- Decimal stock and sale quantities up to 4 decimal places
- Transactional sales that reduce stock
- Credit sales generated automatically from credit payment method
- Expenses per branch
- HQ stock request approval workflow
- Reports endpoint with sales, expenses, credit, and payment breakdown

## Setup

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate   # Windows
# source .venv/bin/activate  # macOS/Linux
pip install -r requirements.txt
copy .env.example .env
python manage.py makemigrations
python manage.py migrate
python manage.py seed_demo
python manage.py runserver
```

## Login

Get JWT tokens:

```http
POST /api/auth/token/
{
  "username": "jerry",
  "password": "1234"
}
```

Use the returned access token:

```http
Authorization: Bearer <access_token>
```

## Main Endpoints

- `/api/users/`
- `/api/branches/`
- `/api/categories/`
- `/api/suppliers/`
- `/api/products/`
- `/api/customers/`
- `/api/branch-stock/`
- `/api/sales/`
- `/api/credit-sales/`
- `/api/credit-sales/{id}/pay/`
- `/api/expenses/`
- `/api/stock-requests/`
- `/api/stock-requests/{id}/approve/`
- `/api/stock-requests/{id}/reject/`
- `/api/stock-requests/{id}/complete/`
- `/api/reports/`

## Important

The current React frontend still uses local storage. To use this backend live, update the frontend store to call these API endpoints with Axios/fetch.