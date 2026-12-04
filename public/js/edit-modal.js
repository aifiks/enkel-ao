/**
 * «✎ Rediger observasjon»-modalen i observasjonslisten (③). Erstatter tidligere
 * navigering til edit.html — samme felt, men vises som modal over index.html i
 * stedet for en egen side. Gjenbruker photo-picker.js og coobserver-picker.js,
 * som også brukes av registrerings-modalen (✎ Flere felt i ②).
 */
import { saveObservations, lastSaveError, activityDisplayName, activityBokmalName, ageDisplayName, ageBokmalName, genderDisplayName, genderBokmalName, unitDisplayName, unitBokmalName, discoveryMethodDisplayName, discoveryMethodBokmalName, loadAllowUnknownCount, speciesDisplayName } from './storage.js?v=v1.69.7';
import { initPhotoPicker } from './photo-picker.js?v=v1.69.7';
import { initCoObserverPicker } from './coobserver-picker.js';
import { initProjectPicker, lagreProsjekt } from './project-picker.js?v=v1.69.7';
import { isoToDate, isoToTime, updateDateTimeInIso } from './datetime-helpers.js';
import { loadSpeciesGroupLists } from './api.js?v=v1.69.7';
import { fyllArtsgruppeSkjema } from './gruppe-skjema.js?v=v1.69.7';
import { sokArter, buildSpeciesResultItem } from './species-search.js?v=v1.69.7';
import { t, applyTranslations } from './i18n.js?v=v1.60.30';
import { isValidPairCount, syncPairGenderOption } from './form-state.js?v=v1.60.30';

let els = null;
let photoPicker = null;
let coObserverPicker = null;
let projectPicker = null;
let prosjektEndret = false;
let _birdAgeOptionsHtml = null;
let _birdGenderOptionsHtml = null;
let currentObservations = null;
let currentIdx = null;
let currentOnSaved = null;

// Tilstand for artssøk i modalen — eksisterende art vises med «Bytt art»-knapp
// tilsvarende sendt.html, og artssøket krever eksplisitt valg fra artslista.
let originalSpecies = null;
let selectedSpecies = null;
let previousSelectedSpecies = null;
let speciesResults = [];
let speciesActiveIndex = -1;
let speciesDebounceTimer = null;
let speciesSearchSeq = 0;

function isOpen() {
  return !!(els && els.modal.style.display === 'flex');
}

function queryEls() {
  return {
    modal: document.getElementById('observation-edit-modal'),
    form: document.getElementById('em-form'),
    speciesSelectedRow: document.getElementById('em-species-selected-row'),
    speciesDisplay: document.getElementById('em-species-display'),
    speciesChangeBtn: document.getElementById('em-species-change-btn'),
    speciesSearchWrap: document.getElementById('em-species-search-wrap'),
    species: document.getElementById('em-species'),
    includeSubtaxa: document.getElementById('em-include-subtaxa'),
    speciesResults: document.getElementById('em-species-results'),
    speciesEmpty: document.getElementById('em-species-empty'),
    speciesStatus: document.getElementById('em-species-status'),
    speciesError: document.getElementById('em-species-error'),
    count: document.getElementById('em-count'),
    activity: document.getElementById('em-activity'),
    age: document.getElementById('em-age'),
    gender: document.getElementById('em-gender'),
    genderPairHint: document.getElementById('em-gender-pair-hint'),
    mammalFieldsRow: document.getElementById('em-mammal-fields-row'),
    unit: document.getElementById('em-unit'),
    discoveryMethod: document.getElementById('em-discovery-method'),
    place: document.getElementById('em-place'),
    date: document.getElementById('em-date'),
    timeFrom: document.getElementById('em-time-from'),
    timeTo: document.getElementById('em-time-to'),
    comment: document.getElementById('em-comment'),
    hideUntil: document.getElementById('em-hide-until'),
    uncertain: document.getElementById('em-uncertain'),
    notSpontaneous: document.getElementById('em-not-spontaneous'),
    interesting: document.getElementById('em-interesting'),
    notRefound: document.getElementById('em-not-refound'),
    notFound: document.getElementById('em-not-found'),
    secondhand: document.getElementById('em-secondhand'),
    privateComment: document.getElementById('em-private-comment'),
    cancelBtn: document.getElementById('em-cancel-btn'),
    medobsPicker: document.getElementById('em-medobs-picker'),
    medobsNewName: document.getElementById('em-medobs-new-name'),
    medobsAddBtn: document.getElementById('em-medobs-new-add-btn'),
  };
}

// Hjelper for å fylle aktiviteter, alder og kjønn per artsgruppe (8 = fugl, 11 = pattedyr)

function hideSpeciesResults() {
  speciesResults = [];
  speciesActiveIndex = -1;
  if (els && els.speciesResults) {
    els.speciesResults.innerHTML = '';
    els.speciesResults.hidden = true;
  }
}

function clearSpeciesError() {
  if (!els) return;
  if (els.speciesError) {
    els.speciesError.textContent = '';
    els.speciesError.hidden = true;
  }
  els.species?.classList.remove('em-species-invalid');
}

function showSpeciesError(message) {
  if (!els) return;
  if (els.speciesError) {
    els.speciesError.textContent = message;
    els.speciesError.hidden = false;
  }
  els.species?.classList.add('em-species-invalid');
}

function speciesLabel(sp) {
  return sp ? (speciesDisplayName(sp) || sp.taxonName || '') : '';
}

function sameSpecies(a, b) {
  if (!a || !b) return false;
  const aId = a.taxonId ?? a.id ?? '';
  const bId = b.taxonId ?? b.id ?? '';
  return a.taxonName === b.taxonName && String(aId) === String(bId);
}

function showSelectedSpeciesView() {
  if (!els) return;
  clearTimeout(speciesDebounceTimer);
  speciesDebounceTimer = null;
  speciesSearchSeq++;
  hideSpeciesResults();
  clearSpeciesError();
  if (els.speciesStatus) els.speciesStatus.textContent = '';
  if (els.speciesEmpty) els.speciesEmpty.style.display = 'none';
  els.species.value = '';
  els.species.classList.remove('species-selected');

  if (els.speciesDisplay) {
    els.speciesDisplay.textContent = '';
    const currentText = speciesLabel(selectedSpecies);
    if (selectedSpecies && originalSpecies && !sameSpecies(selectedSpecies, originalSpecies)) {
      const newSpan = document.createElement('span');
      newSpan.className = 'em-species-new';
      newSpan.textContent = currentText;
      const prevSpan = document.createElement('span');
      prevSpan.className = 'em-species-prev';
      prevSpan.textContent = ` (var ${speciesLabel(originalSpecies)})`;
      els.speciesDisplay.appendChild(newSpan);
      els.speciesDisplay.appendChild(prevSpan);
    } else {
      els.speciesDisplay.textContent = currentText;
    }
  }
  if (els.speciesSelectedRow) els.speciesSelectedRow.hidden = false;
  if (els.speciesSearchWrap) els.speciesSearchWrap.hidden = true;
}

function startSpeciesChange() {
  if (!els) return;
  clearTimeout(speciesDebounceTimer);
  speciesDebounceTimer = null;
  speciesSearchSeq++;
  previousSelectedSpecies = selectedSpecies ? { ...selectedSpecies } : null;
  selectedSpecies = null;
  hideSpeciesResults();
  clearSpeciesError();
  if (els.speciesStatus) els.speciesStatus.textContent = '';
  if (els.speciesEmpty) els.speciesEmpty.style.display = 'none';
  if (els.speciesSelectedRow) els.speciesSelectedRow.hidden = true;
  if (els.speciesSearchWrap) els.speciesSearchWrap.hidden = false;
  els.species.value = '';
  els.species.classList.remove('species-selected');
  if (isOpen()) els.species.focus();
}

function chooseSpeciesItem(index) {
  const item = speciesResults[index];
  if (!item || !els) return;

  selectedSpecies = { ...item };
  previousSelectedSpecies = { ...item };
  showSelectedSpeciesView();
  if (els.speciesChangeBtn && typeof els.speciesChangeBtn.focus === 'function') {
    els.speciesChangeBtn.focus();
  }
}

function renderSpeciesResults() {
  if (!els || !els.speciesResults) return;
  els.speciesResults.innerHTML = '';

  if (!speciesResults.length) {
    els.speciesResults.hidden = true;
    return;
  }

  speciesResults.forEach((item, index) => {
    const div = buildSpeciesResultItem(item, index === speciesActiveIndex, () => {
      chooseSpeciesItem(index);
    });
    els.speciesResults.appendChild(div);
  });

  els.speciesResults.hidden = false;
  const activeEl = els.speciesResults.querySelector('[aria-selected="true"]');
  if (activeEl && typeof activeEl.scrollIntoView === 'function') {
    activeEl.scrollIntoView({ block: 'nearest' });
  }
}

async function runSpeciesSearch(term) {
  if (!els) return;
  const seq = ++speciesSearchSeq;
  const q = (term || '').trim();

  if (q.length < 2) {
    hideSpeciesResults();
    if (els.speciesStatus) els.speciesStatus.textContent = '';
    if (els.speciesEmpty) {
      els.speciesEmpty.style.display = q.length ? 'block' : 'none';
      if (q.length) els.speciesEmpty.textContent = t('species.type_more');
    }
    return;
  }

  if (els.speciesEmpty) els.speciesEmpty.style.display = 'none';
  const includeSubtaxa = Boolean(els.includeSubtaxa && els.includeSubtaxa.checked);
  const obs = currentObservations && currentObservations[currentIdx];
  const speciesGroup = normaliserObsGruppeId(obs);

  const res = await sokArter(q, {
    includeSubtaxa,
    speciesGroup,
    onAoStart: () => {
      if (seq === speciesSearchSeq && els.speciesStatus) {
        els.speciesStatus.textContent = t('species.searching_ao');
      }
    },
  });

  if (seq !== speciesSearchSeq || !isOpen()) return;
  if (els.speciesStatus) els.speciesStatus.textContent = '';

  speciesResults = res.results;
  speciesActiveIndex = speciesResults.length ? 0 : -1;
  renderSpeciesResults();

  if (els.speciesEmpty) {
    if (!speciesResults.length) {
      els.speciesEmpty.style.display = 'block';
      if (res.source === 'offline_empty') {
        els.speciesEmpty.textContent = speciesGroup === '8' ? t('species.no_offline_hits') : t('species.offline_birds_only');
      } else if (res.source === 'ao') {
        els.speciesEmpty.textContent = t('species.no_ao_hits');
      } else if (res.source === 'non_bird_error') {
        els.speciesEmpty.textContent = t('species.non_bird_offline_err');
      } else {
        els.speciesEmpty.textContent = t('species.no_local_hits');
      }
    } else {
      els.speciesEmpty.style.display = 'none';
    }
  }
}

function closeModal() {
  clearTimeout(speciesDebounceTimer);
  speciesDebounceTimer = null;
  speciesSearchSeq++;
  originalSpecies = null;
  selectedSpecies = null;
  previousSelectedSpecies = null;
  hideSpeciesResults();
  clearSpeciesError();
  if (els) {
    if (els.speciesStatus) els.speciesStatus.textContent = '';
    if (els.speciesEmpty) els.speciesEmpty.style.display = 'none';
    els.species.value = '';
    els.species?.classList.remove('species-selected');
    if (els.speciesSelectedRow) els.speciesSelectedRow.hidden = false;
    if (els.speciesSearchWrap) els.speciesSearchWrap.hidden = true;
  }
  els.modal.style.display = 'none';
  currentObservations = null;
  currentIdx = null;
  currentOnSaved = null;
}

function ensureInit() {
  if (els) return;
  els = queryEls();

  photoPicker = initPhotoPicker({
    fileInput: document.getElementById('em-photo'),
    pickBtn: document.getElementById('em-photo-pick-btn'),
    pasteBtn: document.getElementById('em-photo-paste-btn'),
    editBtn: document.getElementById('em-photo-edit-btn'),
    previewWrap: document.getElementById('em-photo-preview-wrap'),
    previewImg: document.getElementById('em-photo-preview'),
    removeBtn: document.getElementById('em-photo-remove-btn'),
  }, isOpen);

  coObserverPicker = initCoObserverPicker({
    container: els.medobsPicker,
    newNameInput: els.medobsNewName,
    addBtn: els.medobsAddBtn,
  });

  projectPicker = initProjectPicker({
    input: document.getElementById('em-project'),
    list: document.getElementById('em-project-list'),
    clearBtn: document.getElementById('em-project-clear'),
    onChange: () => { prosjektEndret = true; },
  });

  if (els.speciesChangeBtn) {
    els.speciesChangeBtn.addEventListener('click', startSpeciesChange);
  }

  els.species.addEventListener('input', () => {
    selectedSpecies = null;
    els.species.classList.remove('species-selected');
    clearSpeciesError();
    clearTimeout(speciesDebounceTimer);
    speciesDebounceTimer = setTimeout(() => {
      runSpeciesSearch(els.species.value);
    }, 250);
  });

  els.species.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && speciesResults.length) {
      e.preventDefault();
      speciesActiveIndex = (speciesActiveIndex + 1) % speciesResults.length;
      renderSpeciesResults();
    } else if (e.key === 'ArrowUp' && speciesResults.length) {
      e.preventDefault();
      speciesActiveIndex = (speciesActiveIndex - 1 + speciesResults.length) % speciesResults.length;
      renderSpeciesResults();
    } else if (e.key === 'Enter') {
      if (els.speciesResults && !els.speciesResults.hidden && speciesResults.length && speciesActiveIndex >= 0) {
        e.preventDefault();
        chooseSpeciesItem(speciesActiveIndex);
      } else if (!selectedSpecies) {
        e.preventDefault();
        clearTimeout(speciesDebounceTimer);
        runSpeciesSearch(els.species.value);
      }
    }
  });

  if (els.includeSubtaxa) {
    els.includeSubtaxa.addEventListener('change', () => {
      if (els.species.value.trim().length >= 2) {
        clearTimeout(speciesDebounceTimer);
        runSpeciesSearch(els.species.value);
      }
    });
  }

  els.cancelBtn.addEventListener('click', closeModal);
  els.modal.addEventListener('click', (e) => {
    if (e.target === els.modal) {
      closeModal();
    } else if (!e.target.closest('.em-species-field')) {
      hideSpeciesResults();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) {
      if (els.speciesResults && !els.speciesResults.hidden) {
        hideSpeciesResults();
        return;
      }
      if (els.speciesSearchWrap && !els.speciesSearchWrap.hidden && previousSelectedSpecies) {
        selectedSpecies = { ...previousSelectedSpecies };
        showSelectedSpeciesView();
        if (els.speciesChangeBtn && typeof els.speciesChangeBtn.focus === 'function') {
          els.speciesChangeBtn.focus();
        }
        return;
      }
      closeModal();
    }
  });

  if (els.count) {
    els.count.addEventListener('input', () => {
      syncPairGenderOption(els.gender, els.count.value, { hintEl: els.genderPairHint });
    });
  }
  if (els.gender) {
    els.gender.addEventListener('change', () => {
      if (els.genderPairHint && els.gender.value) {
        els.genderPairHint.textContent = '';
        els.genderPairHint.style.display = 'none';
      }
    });
  }

  els.form.addEventListener('submit', handleSubmit);
}

function normaliserObsGruppeId(obs) {
  const raw = String((obs && (obs.speciesGroupId || (obs.species && obs.species.speciesGroupId))) || '8').trim();
  return /^\d+$/.test(raw) ? raw : '8';
}

async function populateGroupSelects(obs) {
  if (els.age && _birdAgeOptionsHtml === null) _birdAgeOptionsHtml = els.age.innerHTML;
  if (els.gender && _birdGenderOptionsHtml === null) _birdGenderOptionsHtml = els.gender.innerHTML;

  const groupId = normaliserObsGruppeId(obs);
  const lister = await loadSpeciesGroupLists(groupId).catch((e) => {
    console.error('Kunne ikke laste verdilister:', e);
    return { activities: [] };
  });

  const ageWrap = els.age ? els.age.parentElement : null;
  const genderWrap = els.gender ? els.gender.parentElement : null;
  const unitWrap = els.unit ? els.unit.parentElement : null;
  const methodWrap = els.discoveryMethod ? els.discoveryMethod.parentElement : null;

  if (groupId !== '8') {
    fyllArtsgruppeSkjema(
      lister,
      {
        activitySelect: els.activity,
        ageSelect: els.age,
        genderSelect: els.gender,
        unitSelect: els.unit,
        discoveryMethodSelect: els.discoveryMethod,
        ageWrap,
        genderWrap,
        unitWrap,
        discoveryMethodWrap: methodWrap,
        extraRow: els.mammalFieldsRow,
      },
      {
        activity: obs.activity || '',
        age: obs.age || '',
        gender: obs.gender || '',
        unit: obs.unit || '',
        discoveryMethod: obs.discoveryMethod || '',
        allowDefaultSelected: false,
      }
    );
    if (els.gender) {
      syncPairGenderOption(els.gender, els.count ? els.count.value : '', { hintEl: els.genderPairHint });
    }
    return;
  }

  // Fugl ('8'): behold original fugle-HTML for alder og kjønn og skjul ikke-fugl-felt
  if (ageWrap) ageWrap.style.display = '';
  if (genderWrap) genderWrap.style.display = '';
  if (els.mammalFieldsRow) els.mammalFieldsRow.style.display = 'none';
  if (els.unit) els.unit.value = '';
  if (els.discoveryMethod) els.discoveryMethod.value = '';

  els.activity.innerHTML = '';
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = t('index.common.not_specified');
  els.activity.appendChild(noneOpt);
  (lister.activities || []).forEach((a) => {
    const opt = document.createElement('option');
    opt.value = a.value;
    opt.dataset.canonicalLabel = a.label;
    opt.textContent = activityDisplayName(a.label);
    els.activity.appendChild(opt);
  });

  if (obs.activity) {
    const targetNb = activityBokmalName(obs.activity.trim());
    for (let i = 0; i < els.activity.options.length; i++) {
      const opt = els.activity.options[i];
      const optNb = (opt.dataset && opt.dataset.canonicalLabel) || activityBokmalName(opt.text.trim());
      if (optNb === targetNb) {
        els.activity.selectedIndex = i;
        break;
      }
    }
  } else {
    els.activity.selectedIndex = 0; // «Ikke oppgitt» — funnet har genuint ingen aktivitet
  }

  if (els.age) {
    if (_birdAgeOptionsHtml !== null) {
      els.age.innerHTML = _birdAgeOptionsHtml;
      applyTranslations(els.age);
    }
    els.age.value = ageBokmalName(obs.age || '');
  }

  if (els.gender) {
    if (_birdGenderOptionsHtml !== null) {
      els.gender.innerHTML = _birdGenderOptionsHtml;
      applyTranslations(els.gender);
    }
    els.gender.value = genderBokmalName(obs.gender || '');
    syncPairGenderOption(els.gender, els.count ? els.count.value : '', { hintEl: els.genderPairHint });
  }
}

/**
 * Åpne redigeringsmodalen for observations[index].
 * @param {Array} observations - samme array-referanse som resten av appen bruker
 * @param {number} index
 * @param {() => void} onSaved - kalles etter vellykket lagring, slik at kalleren kan
 *   re-rendre listen (modalen lagrer selv til localStorage, men rendrer ikke om lista)
 */
export function openEditModal(observations, index, onSaved) {
  ensureInit();
  const obs = observations[index];
  if (!obs) return;

  currentObservations = observations;
  currentIdx = index;
  currentOnSaved = onSaved;

  clearTimeout(speciesDebounceTimer);
  speciesDebounceTimer = null;
  speciesSearchSeq++;
  hideSpeciesResults();
  clearSpeciesError();
  if (els.speciesStatus) els.speciesStatus.textContent = '';
  if (els.speciesEmpty) els.speciesEmpty.style.display = 'none';

  originalSpecies = (obs.species && obs.species.taxonName) ? { ...obs.species } : null;
  selectedSpecies = originalSpecies ? { ...originalSpecies } : null;
  previousSelectedSpecies = selectedSpecies ? { ...selectedSpecies } : null;
  if (els.includeSubtaxa) {
    els.includeSubtaxa.checked = Boolean(selectedSpecies && selectedSpecies.isSub);
  }
  if (selectedSpecies) {
    showSelectedSpeciesView();
  } else {
    startSpeciesChange();
  }
  els.count.value = obs.count != null ? obs.count : '';
  els.age.value = ageBokmalName(obs.age || '');
  els.gender.value = genderBokmalName(obs.gender || '');
  els.place.value = obs.placeName || '';
  els.date.value = isoToDate(obs.timestamp);
  els.timeFrom.value = isoToTime(obs.timestamp);
  els.timeTo.value = isoToTime(obs.tilKlokkeslett);
  els.comment.value = obs.comment || '';
  els.hideUntil.value = obs.hideUntil || '';
  els.uncertain.checked = !!obs.uncertain;
  els.notSpontaneous.checked = !!obs.notSpontaneous;
  els.interesting.checked = !!obs.interesting;
  els.notRefound.checked = !!obs.notRefound;
  els.notFound.checked = !!obs.notFound;
  els.secondhand.checked = !!obs.secondhand;
  els.privateComment.value = obs.privateComment || '';

  photoPicker.resetToUntouched();
  if (obs.photo) photoPicker.loadExisting(obs.photo);

  coObserverPicker.setSelected(obs.coObservers);

  projectPicker.setValue(obs.project);
  prosjektEndret = false;

  if (els.genderPairHint) {
    els.genderPairHint.textContent = '';
    els.genderPairHint.style.display = 'none';
  }
  syncPairGenderOption(els.gender, els.count ? els.count.value : '', { hintEl: els.genderPairHint });

  populateGroupSelects(obs);

  els.modal.style.display = 'flex';
}

function handleSubmit(e) {
  e.preventDefault();
  const obs = currentObservations && currentObservations[currentIdx];
  if (!obs) return;

  if ((els.speciesSearchWrap && !els.speciesSearchWrap.hidden) || !selectedSpecies || !selectedSpecies.taxonName) {
    const usePickMsg = Boolean(els.speciesSearchWrap && !els.speciesSearchWrap.hidden && previousSelectedSpecies);
    const key = usePickMsg ? 'sendt.pick_species_from_list' : 'index.em.species_required';
    const fallback = usePickMsg
      ? 'Velg en art fra trefflisten før du lagrer, eller trykk Escape for å beholde opprinnelig art.'
      : 'Du må velge art fra artslisten.';
    const msg = t(key);
    showSpeciesError(msg === key ? fallback : msg);
    els.species.focus();
    if (els.species.value.trim().length >= 2 && (!els.speciesResults || els.speciesResults.hidden)) {
      clearTimeout(speciesDebounceTimer);
      runSpeciesSearch(els.species.value);
    }
    return;
  }

  // Fanget ved registrering (observation-commit.js) — gjelder kun den opprinnelige
  // art+lokalitet+dato-kombinasjonen. Endres noen av dem her, kan ikke det gamle
  // AO-svaret lenger stoles på, og merket ville ellers misvisende bli hengende igjen.
  const gammelArt = obs.species && obs.species.taxonName;
  const gammelTaxonId = obs.species && (obs.species.taxonId ?? obs.species.id);
  const gammeltSted = obs.placeName;
  const gammelDato = (obs.timestamp || '').slice(0, 10);

  obs.species = { ...selectedSpecies };
  const nyTaxonId = obs.species.taxonId ?? obs.species.id;

  const rawCount = els.count.value.trim();
  if (!rawCount) {
    if (!loadAllowUnknownCount()) {
      alert(t('obs.count_required'));
      return;
    }
    obs.count = null;
  } else {
    const parsedCount = parseInt(rawCount, 10);
    if (isNaN(parsedCount) || parsedCount <= 0) {
      alert(t('obs.count_positive'));
      return;
    }
    obs.count = parsedCount;
  }

  const nextGender = els.gender.value ? genderBokmalName(els.gender.value) : '';
  if (nextGender === 'I par' && !isValidPairCount(obs.count)) {
    if (els.genderPairHint) {
      els.genderPairHint.textContent = t('index.gender.pair_requires_even_hint');
      els.genderPairHint.style.display = 'block';
    }
    alert(t('observations.pair_requires_even'));
    return;
  }

  const actOpt = els.activity.options[els.activity.selectedIndex];
  obs.activity = (actOpt && actOpt.value !== '')
    ? ((actOpt.dataset && actOpt.dataset.canonicalLabel) || activityBokmalName((actOpt.text || '').trim()))
    : '';
  obs.age = els.age.value ? ageBokmalName(els.age.value) : '';
  obs.gender = nextGender;
  const groupId = normaliserObsGruppeId(obs);
  if (groupId !== '8') {
    const unitVal = els.unit && els.unit.value ? unitBokmalName(els.unit.value) : '';
    const methodVal = els.discoveryMethod && els.discoveryMethod.value ? discoveryMethodBokmalName(els.discoveryMethod.value) : '';
    if (unitVal) obs.unit = unitVal; else delete obs.unit;
    if (methodVal) obs.discoveryMethod = methodVal; else delete obs.discoveryMethod;
  } else {
    delete obs.unit;
    delete obs.discoveryMethod;
  }
  obs.placeName = els.place.value.trim();

  const nyTimestamp = updateDateTimeInIso(obs.timestamp, els.date.value, els.timeFrom.value);
  const nyTilKlokkeslett = els.timeTo.value
    ? updateDateTimeInIso(obs.tilKlokkeslett || obs.timestamp, els.date.value, els.timeTo.value)
    : null;

  // AO underkjenner tidspunkt frem i tid — samme regel som ved registrering
  // (observation-commit.js). Uten denne kunne redigering smugle inn en
  // observasjon AO importerer, men aldri publiserer.
  const naa = new Date();
  if (new Date(nyTimestamp) > naa) {
    alert(t('obs.time_from_future'));
    return;
  }
  if (nyTilKlokkeslett && new Date(nyTilKlokkeslett) > naa) {
    alert(t('obs.time_to_future'));
    return;
  }

  obs.timestamp = nyTimestamp;
  if (nyTilKlokkeslett) {
    obs.tilKlokkeslett = nyTilKlokkeslett;
  } else {
    delete obs.tilKlokkeslett;
  }

  if (obs.rarityWarning
      && (obs.species.taxonName !== gammelArt
          || String(nyTaxonId ?? '') !== String(gammelTaxonId ?? '')
          || obs.placeName !== gammeltSted
          || nyTimestamp.slice(0, 10) !== gammelDato)) {
    delete obs.rarityWarning;
  }

  obs.comment = els.comment.value.trim();
  if (els.hideUntil.value) obs.hideUntil = els.hideUntil.value; else delete obs.hideUntil;
  if (els.uncertain.checked) obs.uncertain = true; else delete obs.uncertain;
  if (els.notSpontaneous.checked) obs.notSpontaneous = true; else delete obs.notSpontaneous;
  if (els.interesting.checked) obs.interesting = true; else delete obs.interesting;
  if (els.notRefound.checked) obs.notRefound = true; else delete obs.notRefound;
  if (els.notFound.checked) obs.notFound = true; else delete obs.notFound;
  if (els.secondhand.checked) obs.secondhand = true; else delete obs.secondhand;
  if (els.privateComment.value.trim()) obs.privateComment = els.privateComment.value.trim(); else delete obs.privateComment;

  const photoValue = photoPicker.getValue();
  if (photoValue) obs.photo = photoValue;
  else if (photoValue === '') delete obs.photo;

  obs.coObservers = coObserverPicker.getSelected();

  const prosjekt = projectPicker.getValue();
  if (prosjekt) obs.project = prosjekt; else delete obs.project;

  currentObservations[currentIdx] = obs;
  let lagret = saveObservations(currentObservations);

  // localStorage kan være full — særlig på iOS Safari, som har en lav kvote og der
  // et 1600px-bilde som base64 kan sprenge den. Uten dette forsvant bildet i
  // stillhet: setItem kastet, modalen lukket seg som om alt var lagret, og bildet
  // var borte neste gang man så etter.
  if (!lagret && obs.photo) {
    const nyttBilde = typeof photoValue === 'string' && photoValue !== '';
    const kastBildet = nyttBilde || confirm(t('obs.quota_confirm_remove_photo'));
    if (kastBildet) {
      delete obs.photo;
      currentObservations[currentIdx] = obs;
      lagret = saveObservations(currentObservations);
      if (lagret) {
        alert(nyttBilde
          ? t('obs.quota_photo_too_large')
          : t('obs.quota_photo_removed'));
      }
    }
  }
  if (!lagret) {
    alert(t('obs.quota_save_failed')
      + (lastSaveError ? `\n\n(${lastSaveError})` : ''));
    return;
  }

  // Et prosjekt valgt her huskes også til neste funn — samme som i «✎ Flere felt».
  // Bare når det faktisk ble endret: å lagre et gammelt funn uten å røre prosjektet
  // skal ikke overstyre det som gjelder for neste registrering.
  if (prosjektEndret) lagreProsjekt(prosjekt);

  const onSaved = currentOnSaved;
  closeModal();
  if (onSaved) onSaved();
}
