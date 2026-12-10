# Mijn bellijst

De bestaande route `#calls` heet **Mijn bellijst**. De Controlekamer toont de persoonlijke teller en een knop naar deze lijst. De lijst en de teller gebruiken dezelfde serverselectie, bedrijfsrechten en persoonlijke filters.

Standaardvolgorde: vervallen verzonden offertes, vervallen DV-upsell, eigen vervallen opvolging, vervallen opvolging van collega’s, nieuwe leads. Een toekomstige afspraak verschijnt niet. Nieuwe leads zijn alleen zichtbaar wanneer de geselecteerde categorieën geen vervallen acties meer bevatten. Ook wanneer Beheer Nieuwe leads hoger zet, blijft dit de afsluitende fase. Nieuwe scraperleads uit de centrale voorraad verschijnen vanzelf; ze worden niet automatisch verdeeld.

## Beheer en selectie

Onder **Beheer → Instellingen → Mijn bellijst — beheer** staan de versleepbare categorieën, pijlen voor toetsenbordbediening, zichtbaarheid per categorie en bedrijf, en een globale wachttijd van 0–260 werkdagen. De beginwaarde is twee werkdagen. Werkdagen zijn maandag tot en met vrijdag; feestdagen worden niet apart uitgezonderd. De overdrachtgrens volgt de Nederlandse kalenderdatum. Nieuwe bedrijven gebruiken de globale categorie-instellingen en de bestaande gebruikerstoewijzing.

Elke gebruiker kan binnen de toegewezen bedrijven per bedrijf en categorie kiezen welke acties in de eigen lijst staan. Deze voorkeur wordt op de server opgeslagen. Ze verandert geen rechten of eigenaarschap. De beheerstatistiek toont de nu behandelbare en achterstallige acties per gebruiker, plus de voorraad nieuwe leads. Gedeelde acties tellen bij meerdere gebruikers mee. Achterstallig betekent vóór vandaag, volgens Europe/Amsterdam.

## Afwerken en samenwerking

Het belvenster toont de gekoppelde lead direct naast de beluitkomst: projectimpressie, projectgegevens, contactpersonen en betrokken partijen, eigen bedrijfsopvolging, alle eerdere bedrijfsnotities en belhistorie. Op mobiel staan deze onderdelen onder elkaar. De brongegevens worden alleen opgehaald wanneer de gebruiker de centrale lead in deze bedrijfscontext mag bekijken. Notities van andere bedrijven blijven afgeschermd.

Bij een nieuwe lead staat **Verwijder deze lead**. De gebruiker moet een reden invullen en de centrale verwijdering bevestigen. Dit gebruikt dezelfde archivering en importuitsluiting als verwijderen vanuit Leads: de lead verdwijnt voor alle bedrijven, opgeslagen historie blijft behouden en een volgende import brengt hem niet terug. Annuleren bewaart de conceptinvoer in het belvenster. Deze mogelijkheid is beperkt tot nieuwe, voor de gebruiker beschikbare leads; algemene verwijderrechten blijven bij hoofdbeheer.

Het openen van een nieuwe lead legt een bedrijfsovername vast in `leadPickups`. Vanaf dat moment geldt de bestaande instelling **Belwachttijd tussen bedrijven** voor de zichtbaarheid en schrijfcontrole in alle leadschermen. Het eigen bedrijf houdt toegang en een toepasselijke vervallen terugbelafspraak behoudt de bestaande uitzondering. Openen telt niet als telefoongesprek. Automatisch verlengen van vensteraanwezigheid en opnieuw openen binnen de actieve wachttijd verschuiven die termijn niet. Na de ingestelde periode kan een ander bedrijf de lead weer zien en oppakken. Opslaan van een daadwerkelijk belresultaat blijft een gewone belregistratie met een nieuwe wachttijd vanaf dat belmoment.

Op **Terugbelafspraken** kan de hoofdbeheerder kiezen tussen **Alle bedrijven** en een toegewezen bedrijf. De afspraken, pagina-aanduiding en drie tellers volgen die selectie; de keuze blijft bij automatisch verversen behouden.

Bij iedere opvolging staat **Opvolging van {verkoper}**, zowel op de lijstkaart als in het venster. Een opnieuw ingeplande gedeelde afspraak bewaart de oorspronkelijke toegewezen verkoper en diens naam als herkomst. De maker van de afspraak en de leadeigenaar kunnen hiervan afwijken.

In het belvenster zijn **Bedrijfsnaam**, **Naam**, **E-mailadres** en **Telefoonnummer** van het contact bewerkbaar. Zonder eerdere aanpassing wordt de bedrijfsnaam van het actieve leadcontact gebruikt, standaard de hoofdaannemer. **Contactgegevens opslaan** bewaart alleen het contact en laat de conceptnotitie, uitkomst en volgende datum staan. **Opslaan en volgende** bewaart gewijzigde contactgegevens samen met de beluitkomst. Wijzigingen gelden voor de eigen bedrijfsopvolging en blijven bij collega’s en toekomstige belacties zichtbaar. De centrale scrapergegevens blijven behouden. Offertecontacten worden in het bestaande offertedossier opgeslagen met een eigen contactbedrijfsnaam; de factuurklant en offertedatum veranderen daardoor niet. Bij gelijktijdige wijzigingen controleert de server de actuele versie voordat deze wordt overschreven.

Open een actie, kies een uitkomst en vul verplicht een notitie in. Bij Niet opgenomen en Gesproken is een toekomstige datum en tijd verplicht. Bij Geen interesse wordt de notitie als reden vastgelegd. Niet meer bellen sluit de opvolging voor dit bedrijf af en voorkomt toekomstige belacties voor de betreffende lead. Offerte maken opent een bestaand of nieuw offertedossier, binnen dezelfde transactie als de belregistratie. Overslaan zet de actie tijdelijk onderaan de persoonlijke schermlijst; de datum verandert niet. Na herladen is de beheerprioriteit weer leidend.

Een eigen vervallen afspraak wordt na de ingestelde werkdagen zichtbaar bij alle bevoegde collega’s van dat bedrijf. Wanneer een collega die afspraak verwerkt en opnieuw inplant, blijft de oorspronkelijke verkoper toegewezen. Beide gebruikers worden deelnemer en zien de nieuwe afspraak zodra de datum is bereikt. De oorspronkelijke leadeigenaar blijft behouden. Andere collega’s krijgen de opnieuw ingeplande actie na de globale wachttijd. Iedere afspraak blijft één gedeelde registratie.

Openen registreert tijdelijke aanwezigheid per browsertab. Een collega krijgt exact de melding **{Gebruiker} heeft deze belactie ook openstaan.** De melding blokkeert de actie niet. Het scherm verlengt aanwezigheid elke 25 seconden; na 75 seconden zonder verlenging vervalt deze. Sluiten of afmelden ruimt de eigen aanwezigheid op. Een herstart van de service wist alleen de tijdelijke aanwezigheid.

Bij opslaan controleert de server of de actie nog actueel is. Een reeds afgehandelde of gewijzigde actie geeft een conflict; de gebruiker houdt de conceptnotitie in het scherm. Zo kunnen gelijktijdige open vensters elkaars opvolgdatum niet overschrijven. Automatisch dashboardverversen bewaart open belvensters, conceptnotities en gewijzigde filters of beheerinstellingen.

De activiteitentijdlijn van een lead toont een belregistratie en de bijbehorende gespreksnotitie als een activiteit, met de gespreksuitkomst en de notitietekst. Nieuwe registraties koppelen de notitie en het belmoment via hun ID. Bestaande paren zonder deze koppeling worden alleen gecombineerd bij dezelfde auteur, dezelfde tekst en hetzelfde exacte tijdstip. Een notitie wordt maximaal aan een belmoment gekoppeld; afzonderlijke of herhaalde gesprekken blijven behouden. De onderliggende notities, belhistorie en rapportages worden niet verwijderd of verminderd.

## Opslag en controle

`call_list_preferences` bewaart persoonlijke filters; `settings.callList` bewaart beheerregels. `call_list_history` bevat de auteur, uitkomst, verplichte notitie en volgende datum. Leadacties schrijven ook naar de bestaande notities, belhistorie en nieuwsfeed. Opvolging gebruikt de bestaande callbacks met `sharedUserIds`; offerteacties werken de bestaande offertedatum en ontvangers bij. `call_list_offer_due` bewaart het exacte tijdstip wanneer een offerte vanuit de bellijst wordt verzet. De tabel wordt alleen gevolgd zolang de bestaande offertedatum overeenkomt.

De API controleert sessie, menu- en bedrijfsrechten; wijzigingen vereisen dezelfde origin en CSRF-token. Instellingen wijzigen vereist hoofdbeheer met volledige instellingenrechten. Tests: `test/call-list.test.mjs` en `test/call-list-browser.test.mjs`, met echte tweegebruikersbediening, mobiele weergave en conflictafhandeling. De browsertest gebruikt synthetische gegevens en geen productiegegevens.
