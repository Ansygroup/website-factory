// Licensed photographs for the slots a business's own site leaves empty.
//
// A rebuild of a clinic with no pictures is not a clinic site: it is a price list with a headline. When
// the business's own pages carry no photograph for a slot, the page takes one of these instead, and
// every one of them ships captioned "Illustrative image". They are never presented as the business's
// own rooms, and the caption gate fails the build if one appears without it.
//
// Source: Pexels, under the Pexels License (https://www.pexels.com/license/): free to use, no
// attribution required, no selling unaltered copies, and nothing may imply the people or places shown
// endorse a product. That last clause is why every use here is captioned and why the concept notice
// sits at the top of the page.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

export const ILLUSTRATIVE_LICENSE = 'Pexels License (https://www.pexels.com/license/)';

// Chosen for one thing: a dental clinic with no people in frame. A stock photograph of a person on a
// business's rebuilt page reads as that business's patient, which is a claim nobody made.
export const ILLUSTRATIVE = [
  {
    id: '4269361',
    page: 'https://www.pexels.com/photo/black-and-white-dentist-chair-4269361/',
    alt: 'A dental treatment room with a chair beside a window'
  },
  {
    id: '12427085',
    page: 'https://www.pexels.com/photo/dental-clinic-12427085/',
    alt: 'A dental surgery with a chair, a screen and instrument trays'
  },
  {
    id: '6473194',
    page: 'https://www.pexels.com/photo/dentists-office-with-a-green-chair-6473194/',
    alt: 'A dental room with a green chair and wall-mounted equipment'
  },
  {
    id: '15771799',
    page: 'https://www.pexels.com/photo/dental-equipment-in-a-dentistry-office-15771799/',
    alt: 'Dental instruments and equipment on a surgery worktop'
  }
];

const fileUrl = (id, width = 1600) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${width}`;

// Download the photographs into the build's own assets. A photograph that will not fetch is named in
// the notes and left out; it is never replaced by a link to someone else's server.
export async function acquireIllustrative(assetDir, { limit = 4, prefix = 'assets/illustrative' } = {}) {
  const photos = [];
  const notes = [];
  for (const [i, entry] of ILLUSTRATIVE.slice(0, limit).entries()) {
    const name = `${prefix}-${String(i + 1).padStart(2, '0')}.jpg`;
    const file = join(assetDir, name.split('/').pop());
    try {
      const res = await fetch(fileUrl(entry.id), { headers: { 'user-agent': 'website-factory' } });
      if (!res.ok) { notes.push(`${entry.id}: HTTP ${res.status}`); continue; }
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      const dims = spawnSync('identify', ['-format', '%w %h', file], { encoding: 'utf8' });
      const [width, height] = String(dims.stdout || '').trim().split(/\s+/).map(Number);
      if (!width || !height) { notes.push(`${entry.id}: unreadable image`); continue; }
      photos.push({ src: name, alt: entry.alt, width, height, illustrative: true, source: entry.page, license: ILLUSTRATIVE_LICENSE });
    } catch (err) {
      notes.push(`${entry.id}: ${err.message}`);
    }
  }
  return { photos, notes, license: ILLUSTRATIVE_LICENSE };
}
