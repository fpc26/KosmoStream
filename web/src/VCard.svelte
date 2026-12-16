<script>
  import { createEventDispatcher } from 'svelte';
  // One day card, used the same way on Today, Planting Outlook and Extended Outlook.
  export let card;
  export let open = false;
  export let uid = '';
  export let t = (key) => key;   // translator from App (src/i18n.js)
  const dispatch = createEventDispatcher();
  function toggle() { dispatch('toggle'); }
</script>

<!-- The whole card is tappable. The tip button inside it is the keyboard and screen-reader control. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="vcard" class:open style="--c1:{card.c1}; --c2:{card.c2}" on:click={toggle}>
  <div class="vc-head">
    <span class="vc-icon">{@html card.iconSvg}</span>
    <span class="vc-day notranslate">{card.dayName}</span>
    {#if card.parts.length > 1}
      <span class="vc-trans" role="img" aria-label={t('card.transAria', { a: t('dayType.' + card.parts[0].key), b: t('dayType.' + card.parts[1].key) })}>
        <span class="vc-chip" style="--chip:{card.parts[0].color}">{card.parts[0].label}</span><span class="vc-arrow" aria-hidden="true">→</span><span class="vc-chip" style="--chip:{card.parts[1].color}">{card.parts[1].label}</span>
      </span>
    {:else if card.typeLabel}
      <span class="vc-sep" aria-hidden="true">·</span>
      <span class="vc-type">{card.typeLabel}</span>
    {/if}
    {#if card.moonSvg}<span class="vc-moon" title={card.phase} role="img" aria-label={t('card.moonAria', { phase: card.phase })}>{@html card.moonSvg}</span>{/if}
  </div>

  <div class="vc-action">{card.action}</div>

  {#if card.tags.length}
    <ul class="vc-tags">
      {#each card.tags as t}<li class="vc-tag vc-tag--{t.kind}" title={t.title}><span aria-hidden="true">{t.icon}</span> {t.text}</li>{/each}
    </ul>
  {/if}

  <div class="vc-wx">
    {#if card.wx}
      <span class="vc-cond" role="img" aria-label={card.wx.desc || t('card.weather')}>{card.wx.icon}</span>
      <span class="vc-temp">{card.wx.temp}</span>
      <span class="vc-desc">{card.wx.desc}</span>
      <span class="vc-rain" class:vc-rain--high={card.wx.rain >= 60}><span aria-hidden="true">🌧️</span> {t('card.rain', { n: card.wx.rain })}</span>
    {:else}
      <span class="vc-desc vc-desc--none">{t('card.noForecast')}</span>
    {/if}
  </div>

  <button type="button" class="vc-tipbtn" aria-expanded={open} aria-controls={uid}>
    <span class="vc-tip"><b class="vc-do">{t('card.do')}</b> {card.doText}. <b class="vc-avoid">{t('card.avoid')}</b> {card.avoidText}.</span>
    <span class="vc-chev" aria-hidden="true">▾</span>
    <span class="vc-sr">{open ? t('card.showLess') : t('card.showFull')}</span>
  </button>

  {#if open}
    <div class="vc-full" id={uid}>
      <p>{card.full}</p>
      {#if card.wx && card.wx.desc}<p><b>{t('card.forecast')}</b> {card.wx.desc}.</p>{/if}
      {#if card.activities}<p><b>{t('card.bestFor')}</b> {card.activities}</p>{/if}
      {#if card.notes}<p><b>{t('card.note')}</b> {card.notes}</p>{/if}
      {#if card.phase}<p><b>{t('card.moon')}</b> {card.phase}</p>{/if}
    </div>
  {/if}
</div>
