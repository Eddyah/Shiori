<script lang="ts">
  import Icon from '../lib/Icon.svelte'
  let { onsettings }: { onsettings: () => void } = $props()
</script>

<section class="screen" aria-labelledby="history-title">
  <div class="screen-head">
    <div>
      <h2 id="history-title">Historique</h2>
      <div class="sub">Gardé sur ce téléphone uniquement</div>
    </div>
    <button type="button" class="round" aria-label="Réglages" onclick={onsettings}><Icon name="gear" /></button>
  </div>
  <div class="card empty">
    <p><b>L'historique des scans arrive bientôt.</b></p>
    <p>Chaque lecture y sera gardée avec une petite image : la rouvrir réaffichera ses furigana et ses mots sans relire la page. Export et import en un fichier.</p>
  </div>
</section>

<style>
  .empty { padding: 18px; color: var(--ink2); font-size: 15px; }
  .empty p { margin: 0 0 8px; }
  .empty b { color: var(--ink); }
</style>
