// Copie la formation de lecture « Miki et Mimi » dans l'application (src/formation-lecture/contenu-genere/).
//
// Le contenu (65 pages, voix de l'utilisateur) vit dans son propre dossier, hors du dépôt : ce script le recopie ici,
// et le dossier de destination est ignoré par git (jamais commité, jamais poussé).
//
// Usage (depuis mobile/) :   npm run formation:sync
//   dossier source par défaut : <dossier Téléchargements>/application-lecture
//   autre dossier             : npm run formation:sync -- "D:\\chemin\\application-lecture"
//   ou variable d'environnement FORMATION_LECTURE_DIR
//
// À relancer après chaque modification d'une leçon ou chaque nouvel enregistrement de voix (dossier « sons »),
// puis recharger l'application dans Expo Go (touche « r » dans le terminal Metro).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url));
const destination = path.join(ici, '..', 'src', 'formation-lecture', 'contenu-genere');
const source = path.resolve(process.argv[2] || process.env.FORMATION_LECTURE_DIR || path.join(os.homedir(), 'Downloads', 'application-lecture'));
const appSource = path.join(source, 'expo-app');
const preparer = path.join(appSource, 'scripts', 'preparer.js');

if (!fs.existsSync(preparer)) {
  console.error('Dossier de la formation introuvable : « ' + source + ' » (il doit contenir expo-app/scripts/preparer.js).');
  console.error('Indique-le : npm run formation:sync -- "C:\\chemin\\application-lecture"');
  process.exit(1);
}

// 1. La préparation de la formation elle-même (la même que DEMARRER.bat) : pages, voix, consignes composées.
console.log('Préparation de la formation depuis : ' + source);
execFileSync(process.execPath, [preparer], { cwd: appSource, stdio: 'inherit' });

// 2. Copie dans l'application (dossier vidé puis recréé).
fs.rmSync(destination, { recursive: true, force: true });
fs.mkdirSync(path.join(destination, 'sons'), { recursive: true });
for (const f of ['pages.js', 'composition.js']) fs.copyFileSync(path.join(appSource, 'src', f), path.join(destination, f));
// Les voix sont rangées dans « sons/ » à côté du fichier qui les référence (chemin relatif réécrit).
const sons = fs.readFileSync(path.join(appSource, 'src', 'sons.js'), 'utf8').split('"../assets/sons/').join('"./sons/');
fs.writeFileSync(path.join(destination, 'sons.js'), sons);
const dossierSons = path.join(appSource, 'assets', 'sons');
const fichiersSons = fs.existsSync(dossierSons) ? fs.readdirSync(dossierSons).filter((f) => /\.(mp3|m4a|wav|aac)$/i.test(f)) : [];
for (const f of fichiersSons) fs.copyFileSync(path.join(dossierSons, f), path.join(destination, 'sons', f));

console.log('Formation copiée dans mobile/src/formation-lecture/contenu-genere/ : ' + fichiersSons.length + ' fichier(s) de voix.');
console.log('Dans Expo Go : recharge l\'application (touche « r » dans le terminal Metro, ou secoue le téléphone puis « Reload »).');
