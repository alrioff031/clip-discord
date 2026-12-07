# Clip Discord

[![Clip Discord : tes clips de jeu sous 20 Mo, en 1080p, gratuit, sans Nitro](captures/apercu.png)](https://alrioff031.github.io/clip-discord/)

Réduis tes clips de jeu à moins de 20 Mo et publie-les dans un salon Discord en 1080p, gratuitement et sans Nitro.

**➡️ [Ouvrir l'appli](https://alrioff031.github.io/clip-discord/)**

*In English: a free web app that shrinks gaming clips under Discord's 20 MB limit, on your own phone, and posts them to your channel in 1080p. The interface is in French.*

## Pourquoi

Sans Nitro, Discord limite les fichiers à 20 Mo, et son appli mobile réduit encore la qualité des vidéos (720p au mieux). Clip Discord compresse la vidéo sur ton téléphone, puis l'envoie directement dans ton salon par un webhook, sans cette deuxième réduction.

## Ce qu'elle fait

- Compresse en un passage, jusqu'en 1080p, pour des clips de 50 secondes maximum
- Publie dans ton salon avec ta photo et ton pseudo Discord
- Garde tes 10 derniers clips sur ton appareil
- Marche sur iPhone (iOS 16.4 ou plus), Android (Chrome) et ordinateur

## Compresser une vidéo

1. Ouvre [l'appli](https://alrioff031.github.io/clip-discord/) et choisis ta vidéo.
2. Choisis le passage à garder et touche **Compresser**.
3. Touche **Publier**, ou partage la vidéo autrement.

| Accueil | Passage à garder | Compression | Prêt à publier |
|:-:|:-:|:-:|:-:|
| <img src="captures/1-accueil.png" width="200" alt="Écran d'accueil avec la jauge vide et la liste des clips"> | <img src="captures/2-passage.png" width="200" alt="Choix du début et de la fin du passage à garder"> | <img src="captures/3-compression.png" width="200" alt="Compression en cours, à 42 %"> | <img src="captures/4-publier.png" width="200" alt="Clip de 19 Mo prêt, avec le bouton Publier"> |

Sur iPhone, ajoute l'appli à l'écran d'accueil : dans Safari, **Partager → Sur l'écran d'accueil**.

## Publier dans ton serveur

À faire une seule fois. Il faut être propriétaire du serveur, ou avoir le droit « Gérer les webhooks ».

**Sur un ordinateur, dans Discord**

1. Passe la souris sur le salon où iront les vidéos et clique sur la roue crantée.
2. Va dans **Intégrations → Webhooks → Nouveau webhook**.
3. Donne-lui un nom sans le mot « discord », par exemple `Clips`.
4. Clique sur **Copier l'URL du webhook** et envoie-la-toi en privé.

**Sur ton téléphone, dans Clip Discord**

1. Touche **Configurer**, en haut à droite.
2. Colle l'adresse et touche **Activer**.
3. Touche **Se connecter avec Discord** pour afficher ta photo et ton pseudo.

## Inviter tes amis

1. Dans les réglages, touche **Copier le lien pour mes potes** et envoie-le-leur en privé.
2. Sur Android ou ordinateur, ils ouvrent le lien. Sur iPhone, ils ajoutent l'appli à l'écran d'accueil, ouvrent l'icône et collent le lien dans les réglages.
3. Ils touchent **Se connecter avec Discord**.

> **Garde ce lien et l'adresse du webhook secrets.** Toute personne qui les a peut poster dans ton salon. En cas de fuite, supprime le webhook dans Discord et crées-en un autre.

## Vie privée

- La vidéo est compressée sur ton appareil. Elle ne part que si tu la publies ou la partages.
- L'adresse du webhook reste dans ton navigateur. Elle n'est pas dans ce dépôt.
- La connexion Discord lit seulement ton pseudo et ta photo de profil.

## Problèmes courants

| Problème | Solution |
|---|---|
| « Cette vidéo bouge trop » | Raccourcis le passage à la durée conseillée. |
| La publication est lente | C'est le débit d'envoi de ta connexion. Essaie en Wi-Fi. |
| La compression s'arrête quand tu sors de l'appli | L'iPhone met les applis web en pause. Reviens dans l'appli pour continuer. |
| Les messages affichent « APP » | C'est normal : ils sont postés par le webhook. |

## Pour les développeurs

Le code lisible est dans `src/`. Pour recompiler :

```
npm i mediabunny@1.66.2 @mediabunny/aac-encoder@1.66.2 esbuild
npx esbuild src/app.js --bundle --format=esm --splitting --minify --target=safari16.4 --outdir=. --allow-overwrite --external:worker_threads --entry-names=app-[hash] --chunk-names=lib-[hash]
```

Si tu héberges l'appli à une autre adresse, crée ta propre application sur le [portail développeur de Discord](https://discord.com/developers/applications), ajoute ton adresse dans **OAuth2 → Redirects** et remplace `CLIENT_ID` dans `src/direct.js`.

Bibliothèques : [Mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0) et son encodeur AAC, basé sur FFmpeg. Police : [Saira](https://github.com/Omnibus-Type/Saira) (OFL 1.1).

---

Projet indépendant, non affilié à Discord.
