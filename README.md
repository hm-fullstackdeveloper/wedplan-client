
# WedPlan - Wedding Planning Platform

WedPlan is a modern wedding planning platform that connects customers with professional wedding service providers. Customers can explore wedding services and make bookings, vendors can manage their services and bookings, and administrators can manage the overall platform.

## Live Website

- Live Website: YOUR_LIVE_WEBSITE_URL
- Client Repository: YOUR_CLIENT_GITHUB_REPOSITORY_URL
- Server Repository: YOUR_SERVER_GITHUB_REPOSITORY_URL

## Features

### Customer Features
- Browse all approved and active wedding services.
- Search for wedding services.
- Filter services by category and location.
- Sort services by price.
- View detailed service information.
- View vendor information.
- Book wedding services.
- View booking history and booking status.
- Cancel eligible booking requests.
- Manage personal profile information.

### Vendor Features
- Access a protected vendor dashboard.
- Add new wedding services.
- Update and manage existing services.
- View service approval status.
- Manage service availability.
- View customer booking requests.
- Accept or reject booking requests.
- Free plan supports up to 3 active services.
- Upgrade to Premium subscription.
- Premium vendors can manage unlimited active services.
- Premium vendors receive a Premium badge.
- View subscription information.

### Admin Features
- Access a protected admin dashboard.
- View registered users.
- Manage customer and vendor accounts.
- Block or unblock users.
- View submitted services.
- Approve or reject services.
- Manage platform services.
- View subscription transactions.
- Monitor payment information.

### Authentication and Security
- Email and password authentication.
- Google and GitHub social authentication where configured.
- Role-based access control.
- Separate Customer, Vendor, and Admin permissions.
- Protected dashboard routes.
- Server-side authorization.
- Secure user session management.

### Payment and Subscription
- Stripe Checkout integration.
- Stripe Test Mode payment processing.
- Premium subscription for vendors.
- Secure Stripe webhook verification.
- Transaction records stored in MongoDB.
- Premium activation after verified payment confirmation.
- Subscription status and expiry management.

### User Interface
- Responsive design.
- Modern wedding-themed interface.
- Mobile-friendly layout.
- Loading and empty states.
- Success and error notifications.
- Interactive UI components.

## Technology Stack

### Frontend
- Next.js
- React
- TypeScript
- Tailwind CSS
- Shadcn UI
- Framer Motion
- Lucide React

### Authentication
- Better Auth

### Backend Integration
- Express.js
- MongoDB

### Payment
- Stripe Checkout
- Stripe Webhooks

### Other Tools
- ImgBB (image hosting, if configured)
- Git
- GitHub

## Project Structure

```text
wedplan-client/
├── src/
│   ├── app/
│   ├── components/
│   ├── lib/
│   └── ...
├── public/
├── package.json
└── README.md
```

## Installation and Setup

### Prerequisites
- Node.js
- npm
- MongoDB connection
- Required authentication credentials
- Stripe Test Mode credentials

### 1. Clone the Repository

```bash
git clone YOUR_CLIENT_GITHUB_REPOSITORY_URL
```

### 2. Navigate to the Project

```bash
cd wedplan-client
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Environment Variables

Create a `.env.local` file in the project root.

Add the environment variables required by the application:

```env
MONGO_CLIENT_DB_URL=
BETTER_AUTH_SECRET=
BETTER_AUTH_URL=

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=

STRIPE_SECRET_KEY=
STRIPE_PREMIUM_PRICE_ID=
STRIPE_WEBHOOK_SECRET=

IMGBB_API_KEY=
```

Important:
- Use the exact environment variable names referenced in the source code.
- Some variables may be optional depending on enabled features.
- Never publish actual secret values.
- Never commit `.env.local` to GitHub.

### 5. Run the Development Server

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

## Stripe Test Mode Setup

WedPlan uses Stripe Checkout for Premium vendor subscriptions.

To test payments:

1. Configure Stripe Test Mode credentials.
2. Configure the Premium Price ID.
3. Configure the webhook signing secret.
4. Start the Next.js application.
5. Start the Stripe CLI listener for local webhook testing.
6. Complete a test checkout using Stripe test payment details.

Example Stripe CLI command:

```bash
stripe listen --forward-to http://localhost:3000/api/webhooks/stripe --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired,invoice.paid,customer.subscription.updated,customer.subscription.deleted
```

Use the temporary webhook secret provided by Stripe CLI in your local environment.

Premium access must only be activated after verified payment confirmation from Stripe.

A frontend success redirect alone must never activate Premium.

## Database

WedPlan uses MongoDB.

Main application collections include:

- users (authentication-managed user records)
- services
- bookings
- transactions

The transactions collection stores subscription payment information, including vendor ID, plan, amount, currency, Stripe session ID, subscription ID, payment status, and creation date.

## Security

- Keep secret keys in environment variables.
- Never expose Stripe secret keys in frontend code.
- Protect private routes.
- Verify user roles on the server.
- Validate user permissions before performing sensitive operations.
- Verify Stripe webhook signatures.
- Never trust frontend payment status.

## Assignment Submission Checklist

- [ ] Add the live website URL.
- [ ] Add the client GitHub repository URL.
- [ ] Add the server GitHub repository URL.
- [ ] Verify environment variables.
- [ ] Ensure secret files are excluded from Git.
- [ ] Test customer, vendor, and admin functionality.
- [ ] Test Stripe Checkout in Test Mode.
- [ ] Verify payment webhook functionality.
