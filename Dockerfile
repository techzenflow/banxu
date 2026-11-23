FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node package.json server.js deployment.js backup.js smart-schedule.js schedule-report.js weekend-schedule.js attendance-patterns.js rest-patterns.js china-holidays.js ./
COPY --chown=node:node public ./public
RUN mkdir /app/data && chown node:node /app/data
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 SCHEDULE_DATA_DIR=/app/data TZ=Asia/Shanghai
EXPOSE 3000
CMD ["node", "server.js"]
