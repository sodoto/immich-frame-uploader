process.env.DEMO_MODE = 'true';
if (!process.env.ALBUM_FILTER) {
  process.env.ALBUM_FILTER = 'Cadre';
}
if (!process.env.NEW_ALBUM_PREFIX) {
  process.env.NEW_ALBUM_PREFIX = 'Cadre - ';
}

const { startServer } = await import('./server.js');
startServer();
