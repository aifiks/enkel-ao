#!/usr/bin/env python3
"""
Henter verdilister (aktiviteter, alder/stadium, kjønn, enheter, funnmåter)
for valgte artsgrupper fra Artsobservasjoner 3 (GetAllLists) og lagrer dem som
statiske JSON-filer i public/data/artsgrupper/.

Kjøres manuelt før release — aldri per brukerforespørsel.

Eksempler:
    python3 tools/sync_species_group_lists.py --list
    python3 tools/sync_species_group_lists.py --group 11 --dry-run
    python3 tools/sync_species_group_lists.py --group 11
    python3 tools/sync_species_group_lists.py --all-enabled
"""

import argparse
import json
import os
import sys

import httpx

AO3_LISTS_URL = 'https://api.artsobservasjoner.no/lists/Lists/GetAllLists'
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GROUPS_DIR = os.path.join(REPO_ROOT, 'public', 'data', 'artsgrupper')
INDEX_PATH = os.path.join(GROUPS_DIR, 'index.json')


def hent_alle_lister() -> dict:
    """Hent rå verdilister fra AO3 på bokmål."""
    resp = httpx.get(
        AO3_LISTS_URL,
        params={'languageCode': 'nb'},
        headers={'User-Agent': 'Enkel-AO (sync_species_group_lists)'},
        timeout=15,
    )
    resp.raise_for_status()
    return resp.json()


def bygg_gruppe_fil(alle_lister: dict, gruppe_id: int, navn: str = '') -> dict:
    """Ekstraher og normaliser verdilister for én artsgruppe til Enkel-AO-format."""
    def finn(nokkel: str) -> dict:
        return next(
            (r for r in alle_lister.get(nokkel, []) if r.get('speciesGroupId') == gruppe_id),
            {},
        )

    akt_blokk = finn('speciesGroupActivities')
    aktiviteter = []
    for kategori in akt_blokk.get('activityCategories', []):
        kat_navn = (kategori.get('resourceLabel') or '').strip()
        for akt in kategori.get('activity', []):
            label = (akt.get('resourceLabel') or '').strip()
            if not label:
                continue
            rad = {
                'value': str(akt['id']),
                'label': label,
                'category': kat_navn,
            }
            if str(akt['id']) == '23':
                rad['selected'] = True
            aktiviteter.append(rad)

    def enkel_liste(nokkel: str, feltnavn: str) -> list:
        rader = []
        for rad in finn(nokkel).get(feltnavn, []):
            label = (rad.get('resourceLabel') or '').strip()
            if not label:
                continue
            rader.append({'value': str(rad['id']), 'label': label})
        return rader

    return {
        'speciesGroupId': gruppe_id,
        'name': navn or f'Artsgruppe {gruppe_id}',
        'activities': aktiviteter,
        'stages': enkel_liste('speciesGroupStages', 'stages'),
        'genders': enkel_liste('speciesGroupGenders', 'genders'),
        'units': enkel_liste('speciesGroupUnits', 'units'),
        'discoveryMethods': enkel_liste('speciesGroupDiscoveryMethods', 'discoveryMethods'),
    }


def list_tilgjengelige_grupper(alle_lister: dict) -> None:
    """Skriv ut alle speciesGroupId-er som finnes i AO3-svaret."""
    ids = sorted({
        r['speciesGroupId']
        for nokkel in ('speciesGroupActivities', 'speciesGroupStages', 'speciesGroupGenders')
        for r in alle_lister.get(nokkel, [])
        if 'speciesGroupId' in r
    })
    print(f'Fant {len(ids)} artsgrupper i AO3 GetAllLists:')
    for gid in ids:
        data = bygg_gruppe_fil(alle_lister, gid)
        print(
            f'  ID {gid:>2}: '
            f'aktiviteter={len(data["activities"]):>2}, '
            f'stadier={len(data["stages"]):>2}, '
            f'kjønn={len(data["genders"]):>2}, '
            f'enheter={len(data["units"]):>2}, '
            f'funnmåter={len(data["discoveryMethods"]):>2}'
        )


def skriv_gruppe(alle_lister: dict, gruppe_id: int, navn: str = '', dry_run: bool = False) -> None:
    """Skriv public/data/artsgrupper/gruppe_<id>.json (eller vis sammendrag ved --dry-run)."""
    data = bygg_gruppe_fil(alle_lister, gruppe_id, navn=navn)
    malsti = os.path.join(GROUPS_DIR, f'gruppe_{gruppe_id}.json')
    if dry_run:
        print(
            f'[dry-run] {malsti}: '
            f'aktiviteter={len(data["activities"])}, '
            f'stadier={len(data["stages"])}, '
            f'kjønn={len(data["genders"])}, '
            f'enheter={len(data["units"])}, '
            f'funnmåter={len(data["discoveryMethods"])}'
        )
        return
    os.makedirs(GROUPS_DIR, exist_ok=True)
    with open(malsti, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(f'Skrev {malsti}')


def main() -> int:
    parser = argparse.ArgumentParser(description='Synkroniser artsgruppe-verdilister fra AO3.')
    parser.add_argument('--list', action='store_true', help='Vis alle tilgjengelige artsgruppe-ID-er fra AO3')
    parser.add_argument('--group', type=int, action='append', help='Artsgruppe-ID som skal hentes (kan gjentas)')
    parser.add_argument('--all-enabled', action='store_true', help='Oppdater alle aktiverte ikke-fugl-grupper i index.json')
    parser.add_argument('--dry-run', action='store_true', help='Vis resultat uten å skrive filer')
    args = parser.parse_args()

    if not (args.list or args.group or args.all_enabled):
        parser.print_help()
        return 1

    alle_lister = hent_alle_lister()

    if args.list:
        list_tilgjengelige_grupper(alle_lister)
        return 0

    navn_per_id = {}
    if os.path.exists(INDEX_PATH):
        with open(INDEX_PATH, encoding='utf-8') as f:
            index_data = json.load(f)
        for g in index_data.get('groups', []):
            navn_per_id[int(g['id'])] = g.get('nameNb', '')
        if args.all_enabled:
            for g in index_data.get('groups', []):
                gid = int(g['id'])
                if g.get('enabled') and gid != 8:
                    skriv_gruppe(alle_lister, gid, navn=g.get('nameNb', ''), dry_run=args.dry_run)

    for gid in (args.group or []):
        skriv_gruppe(alle_lister, gid, navn=navn_per_id.get(gid, ''), dry_run=args.dry_run)

    return 0


if __name__ == '__main__':
    sys.exit(main())
