// Live Server serves raw files; Vite resolves this branch during development/build.
if (import.meta.env) import('./main.ts')
else location.replace(new URL('./dist/index.html', location.href))
