<script lang="ts">
  import Icon from '../lib/Icon.svelte'
  let { onsettings }: { onsettings: () => void } = $props()
</script>

<section class="screen" aria-labelledby="words-title">
  <div class="screen-head">
    <div>
      <h2 id="words-title">Mes mots</h2>
      <div class="sub">Gardés sur ce téléphone uniquement</div>
    </div>
    <button type="button" class="round" aria-label="Réglages" onclick={onsettings}><Icon name="gear" /></button>
  </div>
  <div class="card empty">
    <p><b>Tes mots et tes kanji arrivent bientôt.</b></p>
    <p>Dans le panneau du bas, toucher un mot ouvrira sa fiche, avec « Ajouter à mes mots » et ses kanji. Ils seront rangés ici, en deux onglets Mots et Kanji, avec recherche et filtres JLPT.</p>
  </div>
</section>

<style>
  .empty { padding: 18px; color: var(--ink2); font-size: 15px; }
  .empty p { margin: 0 0 8px; }
  .empty b { color: var(--ink); }
</style>
