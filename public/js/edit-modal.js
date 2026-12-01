/**
 * «✎ Rediger observasjon»-modalen i observasjonslisten (③). Erstatter tidligere
 * navigering til edit.html — samme felt, men vises som modal over index.html i
 * stedet for en egen side. Gjenbruker photo-picker.js og coobserver-picker.js,
 * som også brukes av registrerings-modalen (✎ Flere felt i ②).
 */
import { saveObservations, lastSaveError, activityDisplayName, activityBokmalName, ageDisplayName, ageBokmalName, genderDisplayName, genderBokmalName, unitDisplayName, unitBokmalName, discoveryMethodDisplayName, discoveryMethodBokmalName, loadAllowUnknownCount } from './storage.js?v=v1.66.0';
import { initPhotoPicker } from './photo-picker.js?v=v1.66.0';
import { initCoObserverPicker } from './coobserver-picker.js';
import { initProjectPicker, lagreProsjekt } from './project-picker.js?v=v1.66.0';
import { isoToDate, isoToTime, updateDateTimeInIso } from './datetime-helpers.js';
import { loadSpeciesGroupLists } from './api.js?v=v1.66.0';
import { fyllArtsgruppeSkjema } from './gruppe-skjema.js?v=v1.66.0';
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

function isOpen() {
  return !!(els && els.modal.style.display === 'flex');
}

function queryEls() {
  return {
    modal: document.getElementById('observation-edit-modal'),
    form: document.getElementById('em-form'),
    species: document.getElementById('em-species'),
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

function closeModal() {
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

  els.cancelBtn.addEventListener('click', closeModal);
  els.modal.addEventListener('click', (e) => {
    if (e.target === els.modal) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) closeModal();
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

  els.species.value = (obs.species && obs.species.taxonName) || '';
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

  // Fanget ved registrering (observation-commit.js) — gjelder kun den opprinnelige
  // art+lokalitet+dato-kombinasjonen. Endres noen av dem her, kan ikke det gamle
  // AO-svaret lenger stoles på, og merket ville ellers misvisende bli hengende igjen.
  const gammelArt = obs.species && obs.species.taxonName;
  const gammeltSted = obs.placeName;
  const gammelDato = (obs.timestamp || '').slice(0, 10);

  obs.species = obs.species || {};
  obs.species.taxonName = els.species.value.trim();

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
