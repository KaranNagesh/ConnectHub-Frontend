# ConnectHub — Full Stack Integration Guide

## Architecture Overview

```
Browser (localhost:4200)
    │
    ├─ /api/**       → Angular Proxy → API Gateway (localhost:8080)
    ├─ /ws/**        → Angular Proxy → API Gateway → WebSocket Service (:8087)
    ├─ /oauth2/**    → Angular Proxy → API Gateway → Auth Service (:8081)
    └─ /login/oauth2 → Angular Proxy → API Gateway → Auth Service (:8081)
```

## Service Port Map

| Service            | Port |
|--------------------|------|
| API Gateway        | 8080 |
| Auth Service       | 8081 |
| Room Service       | 8082 |
| Message Service    | 8083 |
| Media Service      | 8084 |
| Presence Service   | 8085 |
| Notification Svc   | 8086 |
| WebSocket Service  | 8087 |
| Payment Service    | 8088 |
| Service Registry   | 8761 |
| Admin Server       | 9090 |
| Angular Dev Server | 4200 |

---

## Prerequisites

Install and start these before running any service:

### 1. MySQL 8
```bash
# Windows: download MySQL Installer from mysql.com
# Mac:
brew install mysql && brew services start mysql

# Create databases (auto-created on first run via Flyway, but create user):
mysql -u root -p
ALTER USER 'root'@'localhost' IDENTIFIED WITH mysql_native_password BY 'Karan@2004';
FLUSH PRIVILEGES;
exit
```

### 2. Redis
```bash
# Windows: https://github.com/microsoftarchive/redis/releases
# Mac:
brew install redis && brew services start redis

# Verify:
redis-cli ping   # should return PONG
```

### 3. Apache Kafka
```bash
# Download from https://kafka.apache.org/downloads (3.x)
# Extract and from the kafka folder:

# Terminal 1 — Zookeeper:
bin/zookeeper-server-start.sh config/zookeeper.properties
# Windows:
bin\windows\zookeeper-server-start.bat config\zookeeper.properties

# Terminal 2 — Kafka:
bin/kafka-server-start.sh config/server.properties
# Windows:
bin\windows\kafka-server-start.bat config\server.properties
```

---

## Backend Startup Order

**Must start in this exact order** (each service depends on the previous):

### Step 1 — Service Registry (Eureka)
```bash
cd ConnectHub-Backend-main/service-registry
# Copy .env from root:
cp ../.env .env
mvn spring-boot:run
# Wait for: "Started ServiceRegistryApplication" then open http://localhost:8761
```

### Step 2 — Auth Service
```bash
cd ConnectHub-Backend-main/auth-service
cp ../.env .env
mvn spring-boot:run
# Wait for: Flyway migrations complete + "Started AuthServiceApplication"
```

### Step 3 — Room Service
```bash
cd ConnectHub-Backend-main/room-service
cp ../.env .env
mvn spring-boot:run
```

### Step 4 — Message Service
```bash
cd ConnectHub-Backend-main/message-service
cp ../.env .env
mvn spring-boot:run
```

### Step 5 — WebSocket Service
```bash
cd ConnectHub-Backend-main/websocket-service
cp ../.env .env
mvn spring-boot:run
```

### Step 6 — Presence Service
```bash
cd ConnectHub-Backend-main/presence-service
cp ../.env .env
mvn spring-boot:run
```

### Step 7 — Notification Service
```bash
cd ConnectHub-Backend-main/notification-service
cp ../.env .env
mvn spring-boot:run
```

### Step 8 — Media Service
```bash
cd ConnectHub-Backend-main/media-service
cp ../.env .env
mvn spring-boot:run
```

### Step 9 — Payment Service
```bash
cd ConnectHub-Backend-main/payment-service
cp ../.env .env
mvn spring-boot:run
```

### Step 10 — API Gateway (start LAST)
```bash
cd ConnectHub-Backend-main/api-gateway
cp ../.env .env
mvn spring-boot:run
# Wait for: "Started ApiGatewayApplication on port 8080"
```

---

## Frontend Startup

Once API Gateway is running on port 8080:

```bash
cd connecthub-angular
npm install
npm start
# Open http://localhost:4200
```

---

## VS Code — Run All at Once

Create `.vscode/tasks.json` in the backend root to run services in terminals:

```json
{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "Start All Backend",
      "dependsOn": [
        "service-registry", "auth-service", "room-service",
        "message-service", "websocket-service", "presence-service",
        "notification-service", "media-service", "payment-service", "api-gateway"
      ],
      "dependsOrder": "sequence"
    }
  ]
}
```

---

## Environment Variables (.env)

The root `.env` is copied to each service. Key values:

```env
MYSQL_HOST=localhost
MYSQL_USER=root
MYSQL_PASSWORD=Karan@2004
REDIS_HOST=localhost
JWT_SECRET=fUfwkEaeomu7puBOIl0ftR50UPF4CBPUDxZ0lcaGXL2hY3Zai4DS4YO7l4902IJsKVdHyNjdpCL4LX7IGkw2qg==
FRONTEND_URL=http://localhost:4200
GATEWAY_URL=http://localhost:8080
RAZORPAY_KEY_ID=rzp_test_SiQQcQSjhsx48B
RAZORPAY_KEY_SECRET=EenLNRL0WAOrICrTwnZXRFhF
```

---

## What Was Fixed in Angular for Integration

| Issue | Fix Applied |
|---|---|
| Proxy missing OAuth2 routes | Added `/oauth2/**` and `/login/oauth2/**` to `proxy.conf.json` |
| OAuth2 callback read `accessToken` but backend sends `token` | Fixed `oauth2-callback.component.ts` |
| Payment endpoints used `/billing/...` | Fixed to `/payments/subscription/...` |
| `userId` returned as Integer from backend | Normalized to String in `auth.service.ts` |
| No Razorpay integration | Added Razorpay JS SDK in `payment.service.ts` |
| Plans hardcoded with wrong features | Updated to match `SubscriptionTierLimits.java` |
| `proxyConfig` missing from `angular.json` | Added automatically |

---

## Swagger API Docs

Once gateway + all services are running:
- **All APIs (aggregated)**: http://localhost:8080/swagger-ui.html
- **Auth only**: http://localhost:8080/auth-docs/swagger-ui.html
- **Rooms only**: http://localhost:8080/room-docs/swagger-ui.html
- **Messages**: http://localhost:8080/message-docs/swagger-ui.html

---

## Troubleshooting

**"Connection refused" on port 8080** → API Gateway not started yet  
**"Service Unavailable (503)"** → Target microservice crashed or not registered in Eureka  
**WebSocket won't connect** → Check WebSocket Service started + Kafka running  
**OTP emails not arriving** → Check `MAIL_USERNAME` / `MAIL_PASSWORD` in `.env` (use Gmail App Password)  
**MySQL auth error** → Run `ALTER USER 'root'@'localhost' IDENTIFIED WITH mysql_native_password BY 'Karan@2004';`  
**Kafka "leader not available"** → Wait 10s after Zookeeper starts, then start Kafka  
