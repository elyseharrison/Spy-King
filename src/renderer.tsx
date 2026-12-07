import { jsxRenderer } from 'hono/jsx-renderer'

export const renderer = jsxRenderer(({ children }) => {
  return (
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Spy King</title>
        <link rel="icon" href="data:," />
        <link href="/static/style.css?v=pug-collar-tail" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  )
})
