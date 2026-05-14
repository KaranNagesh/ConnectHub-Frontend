# syntax=docker/dockerfile:1

FROM node:22-alpine AS build

ARG RAZORPAY_KEY_ID=rzp_test_placeholder
WORKDIR /app
COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci

COPY . .
RUN sed -i "s/rzp_test_placeholder/${RAZORPAY_KEY_ID}/g" src/environments/environment.prod.ts
RUN npm run build -- --configuration production

FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/connecthub-angular/browser /usr/share/nginx/html

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost/ >/dev/null || exit 1
