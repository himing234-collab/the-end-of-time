import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './',
  plugins: [
    viteSingleFile(),
    {
      name: 'download-attachments',
      configurePreviewServer(server) {
        const attachments = new Map([
          ['/download/end-of-time.html', 'end-of-time.html'],
          ['/download/end-of-time-source.zip', 'end-of-time-source.zip'],
        ]);
        server.middlewares.use((request, response, next) => {
          const filename = attachments.get(request.url?.split('?')[0]);
          if (filename) response.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');
          next();
        });
      },
    },
  ],
});
