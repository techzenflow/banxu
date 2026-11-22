const path = require('node:path');
const {backup} = require('./deployment');
try {
  console.log('备份完成：'+backup(process.env.SCHEDULE_DATA_DIR || path.join(__dirname, 'data')));
} catch (error) {
  console.error('备份失败：'+error.message);
  process.exitCode=1;
}
