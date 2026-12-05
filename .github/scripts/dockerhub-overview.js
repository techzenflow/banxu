const fs = require('node:fs/promises');

async function updateOverview() {
  const {DOCKERHUB_USERNAME: username, DOCKERHUB_TOKEN: secret} = process.env;
  if (!username || !secret) throw new Error('Docker Hub credentials are missing.');
  const markdown = await fs.readFile('docs/dockerhub.md', 'utf8');
  const jsonHeaders = {'Content-Type':'application/json'};
  const authorization = await fetch('https://hub.docker.com/v2/auth/token', {
    method:'POST', headers:jsonHeaders, body:JSON.stringify({identifier:username,secret}),
    signal:AbortSignal.timeout(20000)
  });
  if (!authorization.ok) throw new Error('Docker Hub token exchange returned HTTP ' + authorization.status);
  const {access_token: token} = await authorization.json();
  if (!token) throw new Error('Docker Hub did not return an access token.');

  const response = await fetch('https://hub.docker.com/v2/repositories/' + encodeURIComponent(username) + '/banxu', {
    method:'PATCH', headers:{...jsonHeaders,Authorization:'Bearer ' + token},
    body:JSON.stringify({description:'班序 · 团队排班、日历和换班管理',full_description:markdown}),
    signal:AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('Docker Hub overview update returned HTTP ' + response.status);
  console.log('Docker Hub repository overview updated.');
}

updateOverview().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
