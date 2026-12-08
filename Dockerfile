FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json server.js static-assets.js my-shifts.js calendar-clear-recovery.js deployment.js backup.js audit.js smart-schedule.js schedule-report.js weekend-schedule.js attendance-patterns.js rest-patterns.js china-holidays.js ./
COPY public ./public
RUN mkdir /app/data
USER root
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 SCHEDULE_DATA_DIR=/app/data TZ=Asia/Shanghai
EXPOSE 3000
CMD ["node", "server.js"]
