import { Hono } from 'hono'
import { renderer } from './renderer'

const app = new Hono()

app.use(renderer)

app.get('/', (c) => {
  return c.render(
    <main class="game-page">
      <h1 class="game-title">SPY KING</h1>
      <div class="game-frame">
        <canvas
          id="game"
          width="960"
          height="540"
          aria-label="Spy King: sneak past guards and lasers to steal the jewel, then the pug, then the mistletoe"
        ></canvas>
        <div id="overlay" class="overlay">
          <h2 id="overlay-title">SPY KING</h2>
          <p id="overlay-text"></p>
          <nav id="level-select" class="level-select" aria-label="Choose a level">
            <button type="button" class="level-button" data-level="0">1 · Sewer Vault</button>
            <button type="button" class="level-button" data-level="1">2 · London</button>
            <button type="button" class="level-button" data-level="2">3 · Winter Village</button>
          </nav>
        </div>
      </div>
      <section class="controls" aria-label="Controls">
        <p>
          <kbd>←</kbd> <kbd>→</kbd> Move &nbsp;·&nbsp; <kbd>↑</kbd> Jump &nbsp;·&nbsp; <kbd>↓</kbd> Crouch
          (hold <kbd>↓</kbd> + move to sneak)
        </p>
        <p>
          <kbd>Enter</kbd> / <kbd>Space</kbd> start &nbsp;·&nbsp; <kbd>R</kbd> retry from checkpoint &nbsp;·&nbsp; <kbd>Shift</kbd>+<kbd>R</kbd> restart level
        </p>
      </section>
      <script src="/static/game.js?v=santacut"></script>
    </main>
  )
})

export default app
