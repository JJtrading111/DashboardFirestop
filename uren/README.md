# MSGroup Urenregistratie · Fase 1

Nederlandstalige PWA voor werkregistraties. De privétestsite gebruikt uitsluitend voorbeeldaccounts. Kies op de startpagina een beheerder, bemiddelaar of zzp’er. Een zzp’er kiest bij de eerste aanmelding een pincode van zes cijfers en bevestigt het locatiegebruik. Bij Start werk en Stop werk kan een voorbeeldaccount kiezen tussen toestel-GPS en een voorbeeldlocatie.

## Lokaal starten

Vereist Node 22.13 of hoger. Er hoeven geen pakketten te worden geïnstalleerd.

    npm run dev
    npm test
    npm run build

Open http://127.0.0.1:4173. De testgegevens zijn lokaal standaard tijdelijk. Stel desgewenst MSGROUP_DB in op een bestand voor blijvende opslag. De ontwikkelserver gebruikt dezelfde API en migratie als de Workers-versie.

## Inrichting

Sites heeft een D1-binding met de naam DB. De SQL-migratie wordt bij het publiceren meegenomen. De testsite draait met DEMO_MODE=1 en vereist via Sites een geverifieerde bezoeker. Bij een productie-inrichting zijn een aparte, lege database en een app-origin die de eigen inlogroutes bereikbaar maakt vereist. Stel DEMO_MODE in op 0 en configureer APP_URL, ADMIN_EMAIL, MAIL_FROM en het geheime RESEND_API_KEY. ADMIN_NAME is optioneel. De eerste beheerder gebruikt een e-maillink. Beheerders en bemiddelaars kunnen daarna een eigen wachtwoord instellen.

Sessies gebruiken een HttpOnly-cookie. De worker controleert per serveraanvraag de rol en filtert registraties op zzp’er of bemiddelaar in de SQL-query. De bemiddelaar van een registratie wordt bepaald door de koppeling op de werkdag. Wijzigingen worden geaudit. E-maillinks zijn eenmalig bruikbaar. De GPS-cirkel wordt op de server gecontroleerd. Offline acties zijn versleuteld op het toestel en worden bij verbinding in volgorde gesynchroniseerd. De in-appretentie draait dagelijks bij het eerste sessieverzoek. De Worker bevat ook een scheduled-handler voor een productiecron.

PDOK verzorgt geocodering en Leaflet gebruikt OpenStreetMap-kaarttegels. GPS-sortering gebruikt de laatste klokmeting van het toestel; de app leest bij het openen van de projectenlijst geen locatie uit.
