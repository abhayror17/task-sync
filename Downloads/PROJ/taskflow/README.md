# ⚡ TeamSync — Project Management App

A full-stack project management application with role-based access control, built with Node.js + Express + SQLite (libSQL) + vanilla JS frontend.

## Features

- **Authentication** — JWT-based signup/login with bcrypt password hashing
- **Role-Based Access** — Admin (full access) and Member (project-scoped)
- **Projects** — Create, manage, invite members with per-project roles
- **Tasks** — Create, assign, track with Kanban board + list view
- **Dashboard** — Stats, overdue tasks, recent activity, team overview (admin)
- **Comments** — Per-task comment threads
- **REST API** — All endpoints documented below

## Tech Stack

| Layer | Tech |
|-------|------|
| Backend | Node.js, Express |
| Database | SQLite via @libsql/client |
| Auth | JWT + bcrypt |
| Frontend | Vanilla JS, CSS custom properties |
| Deployment | Railway |

## Local Development

```bash
cd backend
cp .env.example .env
npm install
node server.js
```

Open http://localhost:3001

## 🚀 Deploy to Railway

### Option A: Railway CLI

```bash
# Install Railway CLI
npm install -g @railway/cli

# Login
railway login

# From the backend/ directory:
cd backend
railway init
railway up

# Set environment variables
railway variables set JWT_SECRET=your-secret-here
railway variables set NODE_ENV=production
```

### Option B: Railway Dashboard (GitHub)

1. Push this repo to GitHub
2. Go to [railway.app](https://railway.app) → New Project → Deploy from GitHub
3. Select your repo, set **Root Directory** to `backend`
4. Add environment variables:
   - `JWT_SECRET` = any random secret string (generate with `openssl rand -base64 32`)
   - `NODE_ENV` = production
5. Railway auto-detects Node.js and deploys

### Persistent Database on Railway

By default, Railway's filesystem is ephemeral. For persistent data:

**Option 1: Railway Volume**
```bash
railway volume add --mount /data
# Then set: DATABASE_URL=file:/data/teamsync.db
```

**Option 2: Turso (Hosted libSQL - free tier)**
```bash
# Install turso CLI
curl -sSfL https://get.tur.so/install.sh | bash

# Create DB
turso db create teamsync

# Get connection string
turso db show teamsync --url
turso db tokens create teamsync

# Set on Railway:
# DATABASE_URL=libsql://teamsync-xxx.turso.io
# TURSO_AUTH_TOKEN=your-token
```

## API Reference

### Auth
```
POST /api/auth/signup    { name, email, password, role? }
POST /api/auth/login     { email, password }
GET  /api/auth/me        → current user
```

### Projects
```
GET    /api/projects                     → list projects
POST   /api/projects                     { name, description }
GET    /api/projects/:id                 → project details + members
PUT    /api/projects/:id                 { name, description, status }
DELETE /api/projects/:id
POST   /api/projects/:id/members         { email, role }
GET    /api/projects/:id/members
DELETE /api/projects/:id/members/:userId
```

### Tasks
```
GET    /api/projects/:id/tasks           ?status=&priority=&assignee_id=
POST   /api/projects/:id/tasks           { title, description, status, priority, assignee_id, due_date }
PUT    /api/projects/:id/tasks/:taskId
DELETE /api/projects/:id/tasks/:taskId
GET    /api/projects/:id/tasks/:taskId/comments
POST   /api/projects/:id/tasks/:taskId/comments  { content }
```

### Dashboard
```
GET /api/dashboard        → stats, overdue, recent, team (admin)
GET /api/dashboard/users  → all users (admin only)
```

## Database Schema

```sql
users (id, name, email, password, role, created_at)
projects (id, name, description, status, owner_id, created_at, updated_at)
project_members (id, project_id, user_id, role, joined_at)
tasks (id, title, description, status, priority, project_id, assignee_id, creator_id, due_date, created_at, updated_at)
task_comments (id, task_id, user_id, content, created_at)
```

## RBAC Rules

| Action | Admin | Project Admin | Project Member | Task Assignee |
|--------|-------|--------------|----------------|---------------|
| View all projects | ✅ | ❌ | ❌ | ❌ |
| Create project | ✅ | ✅ | ✅ | ✅ |
| Delete project | ✅ | Owner only | ❌ | ❌ |
| Add members | ✅ | ✅ | ❌ | ❌ |
| Create task | ✅ | ✅ | ✅ | ✅ |
| Edit task | ✅ | ✅ | Creator/Assignee | ✅ |
| Delete task | ✅ | ✅ | Creator | ❌ |
| View team (all users) | ✅ | ❌ | ❌ | ❌ |

## Demo Accounts

Create accounts via signup. Use role `admin` for full access.
