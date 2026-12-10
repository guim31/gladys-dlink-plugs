# Prises Wi-Fi D-Link

Pilotez depuis Gladys les prises Wi-Fi D-Link de la gamme mydlink Home, par
leur API locale HNAP : ni compte mydlink, ni cloud.

| Modèle   | Dans Gladys                                                                |
| -------- | -------------------------------------------------------------------------- |
| DSP-W215 | Interrupteur (marche/arrêt), puissance, énergie et température de la prise |
| DSP-W110 | Interrupteur (marche/arrêt)                                                |

Les autres prises HNAP de la famille fonctionnent de la même façon :
l'intégration lit ce que propose chaque prise dans sa propre liste de modules.

> **Développée sans le matériel : vos retours sont les bienvenus.** Cette
> intégration a été écrite d'après le protocole utilisé par Home Assistant
> (bibliothèque pyW215) et ioBroker.mydlink, et testée contre une prise simulée
> qui vérifie les signatures comme une vraie et répond avec les réponses
> relevées par ces projets sur une DSP-W215. Dites-nous comment elle se comporte
> avec la vôtre : https://github.com/guim31/gladys-dlink-plugs/issues

## Ce qu'il faut

- Gladys 5.1 ou plus récent.
- Des prises D-Link installées sur votre Wi-Fi avec l'application mydlink
  Home, sur le même réseau local que Gladys.
- Le code PIN de chaque prise : 6 chiffres imprimés sous la prise (et sur la
  carte de la boîte).
- Les DSP-W115 et DSP-W118 à micrologiciel récent parlent un autre protocole
  (WebSocket) : elles ne sont pas prises en charge, la recherche le signale.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis installez **D-Link Wi-Fi plugs**
   depuis le store (ou **Installer depuis GitHub** avec
   `https://github.com/guim31/gladys-dlink-plugs`).
2. Dans **Codes PIN des prises**, saisissez le code PIN de chaque prise,
   séparés par des virgules. L'intégration trouve quel code ouvre quelle
   prise.
3. Ouvrez l'onglet **Découverte** : les prises du réseau sont trouvées seules
   (mDNS, relayé par Gladys). Ajoutez celles que vous voulez.
4. Une prise n'est pas trouvée (autre sous-réseau, mDNS filtré) ? Saisissez
   son adresse IP dans **Adresses IP des prises**, puis lancez **Rechercher les
   prises D-Link**. Donnez-lui une adresse fixe dans votre box.

Réglages :

- **Codes PIN des prises** : un champ secret, jamais réaffiché. Pour ajouter
  une prise, saisissez de nouveau tous les codes. Pour qu'aucune prise ne
  bloque ses connexions après de mauvais codes, chaque prise reçoit un code à
  la fois, à 30 secondes d'intervalle après un refus : avec plusieurs codes,
  trouver toutes les prises peut prendre quelques minutes. Le code qui a
  ouvert une prise est retenu (jusqu'au redémarrage de l'intégration) et
  essayé en premier.
- **Adresses IP des prises** : facultatif, séparées par des virgules ; `:port`
  seulement si la prise n'écoute pas sur le port 80.
- **Intervalle de rafraîchissement** : fréquence de lecture de chaque prise
  ajoutée (10 s, 30 s, 1 min, 2 min ou 5 min ; 30 s par défaut). Home
  Assistant les lit toutes les 2 minutes.
- **Langue des noms de fonctionnalités** : utilisée à l'ajout d'une prise.

## Les appareils dans Gladys

Chaque prise ajoutée a :

- **Marche/arrêt** : la prise.
- **Puissance** (DSP-W215) : la puissance consommée en ce moment, en W.
- **Énergie** (DSP-W215) : le compteur d'énergie de la prise, en kWh. Selon le
  micrologiciel, le compteur peut repartir de zéro au début de la période
  réglée dans l'application mydlink (chaque mois, par exemple).
- **Température de la prise** (DSP-W215) : la température à l'intérieur de la
  prise, en °C — pas celle de la pièce.

Le nom de l'appareil est celui donné dans l'application mydlink ; renommez-le
dans Gladys si vous le souhaitez. Un appui sur le bouton de la prise ou une
programmation mydlink arrive dans Gladys à la lecture suivante. Le badge de
chaque prise indique si elle répond (local) ou non (injoignable). Chaque prise
est reconnue par son adresse MAC : quand son adresse IP change, l'intégration
la retrouve par mDNS.

## Widget du tableau de bord

**Prises D-Link** : toutes les prises D-Link d'un coup d'œil, avec leur état,
la puissance consommée (DSP-W215) ou « ne répond pas », et un bouton **Tout
éteindre** (avec confirmation) pour quand vous partez ou allez vous coucher.

Réglages du widget : **Prises affichées** (laisser vide pour toutes, 10 au
plus) et **Afficher le bouton Tout éteindre**.

## Scènes

### Déclencheurs

- **Une prise D-Link ne répond plus** : deux lectures de suite sans réponse
  (débranchée, coupure de courant, Wi-Fi perdu). Filtre facultatif sur la
  prise ; la variable `name` contient son nom.
- **Une prise D-Link répond de nouveau** : la prise est de retour après une
  absence.

Rien ne se déclenche pour une prise déjà injoignable au démarrage de
l'intégration.

### Actions

- **Inverser une prise D-Link** : l'éteint si elle est allumée, l'allume si
  elle est éteinte, après l'avoir lue (un appui sur son bouton est pris en
  compte). Sortie : `on`.

Allumer ou éteindre une prise passe par l'action de scène habituelle de Gladys
sur sa fonctionnalité **Marche/arrêt** ; un seuil sur la **Puissance** (un
lave-linge qui termine) passe par la condition habituelle sur l'appareil.

### Idées de scènes

- Le lave-linge a fini : la **Puissance** passe sous 3 W, envoyer un message.
- **Une prise D-Link ne répond plus** sur la prise du congélateur : envoyer un
  message.
- Un bouton Zigbee : **Inverser une prise D-Link** de la lampe du salon.

## Dépannage

- **« Aucun code PIN ne correspond »** dans le compte rendu de recherche :
  vérifiez les codes de **Codes PIN des prises** (6 chiffres sous chaque
  prise).
- **Introuvable dans Découverte** : vérifiez que la prise est sur le même
  réseau que Gladys, puis saisissez son adresse IP dans les réglages.
- **« Non prises en charge »** : une DSP-W115 ou DSP-W118 à micrologiciel
  récent, qui ne parle plus HNAP.
- **« Ne répond pas »** : la prise est débranchée, hors de portée du Wi-Fi ou
  a changé d'adresse IP ; l'intégration la recherche de nouveau toutes les 10
  minutes. Une adresse fixe dans la box l'évite.
- Logs : réglez `LOG_LEVEL=debug` sur l'intégration pour voir la cause de chaque requête en échec.

## Limites

- Réseau local seulement : le cloud mydlink n'est jamais utilisé.
- Les prises sont lues, elles ne préviennent pas : un changement fait sur la
  prise arrive dans Gladys à la lecture suivante.
- Les programmations et les autres réglages restent dans l'application
  mydlink.
- Anciens micrologiciels de la DSP-W215 (1.x, le « legacy protocol » de Home
  Assistant) : la puissance peut manquer ; mettez la prise à jour dans
  l'application mydlink.
- Développée sans le matériel (voir plus haut).

D-Link et mydlink sont des marques de D-Link Corporation. Cette intégration
n'est ni affiliée à D-Link, ni approuvée par D-Link.
