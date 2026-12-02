import { Hono } from 'hono'
import { renderer } from './renderer'

const app = new Hono()

app.use(renderer)

app.get('/', (c) => {
  return c.render(
    <main class="game-page">
      <h1 class="game-title">SPY KING</h1>
      <div id="game-view" class="game-frame">
        <div class="hud" aria-hidden="true">
          <div class="hud-detect">
            <span>DETECTION</span>
            <div class="meter">
              <div id="detect-bar"></div>
            </div>
          </div>
          <div class="hud-right">
            <span>MISSION: RETRIEVE THE MONEY BAG</span>
            <span id="sneak-tag" class="sneak-tag" hidden>
              SNEAKING
            </span>
          </div>
        </div>
        <div id="overlay" class="overlay">
          <h2 id="overlay-title">SPY KING</h2>
          <p id="overlay-text">Loading...</p>
          <button id="start-button" class="start-button" type="button" autofocus>
            Start
          </button>
        </div>
      </div>
      <section class="controls" aria-label="Controls">
        <p>
          <kbd>←</kbd> <kbd>→</kbd> Move &nbsp;·&nbsp; <kbd>↑</kbd> Jump &nbsp;·&nbsp; <kbd>↓</kbd> Crouch
          (hold <kbd>↓</kbd> + move to sneak)
        </p>
        <p>
          <kbd>Enter</kbd> / <kbd>Space</kbd> start &nbsp;·&nbsp; <kbd>R</kbd> restart
        </p>
      </section>
      <script type="module" src="/static/game.js"></script>
    </main>
  )
})

export default app
