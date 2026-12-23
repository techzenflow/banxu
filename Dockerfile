FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54
WORKDIR /app
COPY package.json server.js overtime.js static-assets.js my-shifts.js calendar-clear-recovery.js deployment.js backup.js audit.js smart-schedule.js schedule-report.js weekend-schedule.js attendance-patterns.js rest-patterns.js china-holidays.js ./
COPY public ./public
RUN apk add --no-cache tzdata ca-certificates && mkdir /app/data
USER root
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 SCHEDULE_DATA_DIR=/app/data TZ=Asia/Shanghai
EXPOSE 3000
CMD ["node", "server.js"]
