# Staaltraject

Onder Beheer → Instellingen → Staaltraject koppelt de hoofdbeheerder elk dashboardbedrijf aan één bestaand Calculator-bedrijf. Haal de keuzelijst op, kies het bedrijf en sla op. Het systeem bewaart het bedrijfsnummer. Stel per bedrijf de offerteafzender, teksten, herinneringstermijn, werkdag van acht mensuren, meldgrens en rechten per werkrol in. Bij Werkrollen en extra calculatiebedrijven kan dezelfde gebruiker alle calculaties van een tweede bedrijf openen. De hoofdbeheerder houdt groepsoverzicht.

De hoofdbeheerder kiest onder **Beheer → Instellingen → Toegang per gebruiker** welke menuonderdelen zichtbaar zijn. Vanuit **Bedrijven & gebruikers → Menutoegang** staat de juiste persoon al geselecteerd. Gebruik de vinkjes per onderdeel of zet de hele groep Leads of Beheer aan of uit. Kies daarna **Toegang opslaan**. Een functie beschikbaar maken in het menu geeft de gebruiker uitsluitend de handelingen van de toegewezen werkrollen.

Een verkoper vraagt de staalcalculatie aan vanuit de lead. In Calculator opent de calculator het dossier met de dashboardaanmelding. Leg na het rekenen de berekening vast als offerteversie. Het dashboard bewaart het bedrag, de begrote tijd en de gedeelde PDF. Controleer de PDF en de ontvangers vóór verzending. Bij Offertes staan de verzendresultaten, gesprekken, herinneringen en uitkomsten per inschrijver. Bij een onzekere uitkomst controleert de verzender eerst de map Verzonden items.

Na gunning plant de projectleider het project en de betrokken medewerker. Geef de monteur in het bestaande Urenbeheer de urenrol voor een medewerker. Onder Uren opent die medewerker de bedrijfswerkplek voor staalprojecten. Die werkplek heeft eigen planning, klokregistraties, urencontrole en opslag per bedrijf. De oude gedeelde urenwerkplek is uitsluitend beschikbaar voor hoofdbeheer met urentoegang. Een medewerker opent via Uren rechtstreeks de werkplek van het eigen bedrijf. De oorspronkelijke registraties worden bewaard. Urenmeldingen gebruiken de werkelijk afgesloten tijd, inclusief goedgekeurde correcties. Reistijd en pauze tellen apart. Een project heeft één open melding voor dezelfde grens.

## Microsoft 365 inrichten

De webservice gebruikt de Railway-variabelen `STEEL_GRAPH_TENANT`, `STEEL_GRAPH_CLIENT` en `STEEL_GRAPH_SECRET` voor de Exchange-app. Beheer de sleutel uitsluitend als geheim. Beperk de verzendmachtiging met Exchange Application RBAC tot de goedgekeurde bedrijfsafzenders. Controleer eventuele andere machtigingen van dezelfde app omdat die aanvullend kunnen werken. De toepassing gebruikt een app-aanmelding bij Microsoft Graph voor afzonderlijke berichten met PDF. Een positieve verzendstatus betekent dat Microsoft het bericht heeft aangenomen. De eerste productietest gebruikt vooraf afgesproken testontvangers. [Exchange-machtigingen](https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac) · [Microsoft Graph-verzending](https://learn.microsoft.com/en-us/graph/api/user-sendmail)

## Beveiligingsvoorstel in volgorde van prioriteit

1. **Bescherm beheeraccounts.** Voer phishingbestendige MFA met passkeys of beveiligingssleutels in voor dashboardbeheerders, GitHub, Railway en Microsoft 365. Bewaar herstelmiddelen gescheiden. Voor gevoelige handelingen zoals het wijzigen van de bedrijfsafzender of het uitdelen van groepsrechten is een extra identiteitscontrole passend.
2. **Toets de bedrijfsgrens bij iedere release.** Gebruik testaccounts in twee bedrijven. Controleer rollen, directe documentlinks, het intrekken van extra calculatierechten en uitloggen met een tweede tabblad open. Controleer dat alleen hoofdbeheer de oorspronkelijke gedeelde urenwerkplek kan openen. [OWASP over toegangscontrole](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)
3. **Beperk de invloed van externe invoer.** Toon scrapertekst als tekst en behandel PDF’s, bijlagen en berichten van klanten als externe inhoud. Geef een eventuele AI-leesfunctie alleen de documenten van het toegestane dossier. Mail versturen, bestanden wijzigen en rechten toekennen moeten via afzonderlijke, gecontroleerde acties lopen. Een instructie in een document verleent geen toestemming. [OWASP over promptinjectie](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html)
4. **Maak misbruik zichtbaar.** Leg toewijzingen, afzenderwijzigingen, opvallend veel exports, mislukte aanmeldingen en ongebruikelijke verzendvolumes vast. Stuur de waarschuwing naar de dienstdoende beheerder met tijd, bedrijf, actor en concrete vervolgstap. Leg vast wie toegang kan intrekken en een verzendrij kan stilzetten. Houd tokens, wachtwoorden en documentinhoud uit die logs.
5. **Oefen herstel.** Maak afzonderlijk beschermde back-ups van de dashboarddatabase, Calculator-database, bestanden en bedrijfsgebonden urenopslag. Test terugzetten in een geïsoleerde omgeving. Zet daar uitgaande e-mail uit. Controleer na herstel vóór herstart van de verzendrij welke berichten Microsoft al heeft aangenomen. Pas dependency- en geheimenscans toe in GitHub; laat een tweede persoon wijzigingen aan authenticatie en verzendrechten beoordelen.

## Eerste controles voor hoofdbeheer

| Wanneer | Verantwoordelijke | Geslaagd wanneer |
| --- | --- | --- |
| Direct | Technisch beheer | De gepubliceerde Calculator accepteert uitsluitend een bevestigde identiteit voor afgeschermde gegevens. Oude sessies zijn vervallen. Het beheer beoordeelt de beschikbare toegangslogs op onverwacht gebruik. |
| Vóór de eerste klantmail | Microsoft 365-beheerder en hoofdbeheer | Per bedrijf is één afzender toegestaan. Een overeengekomen testontvanger ontvangt de juiste PDF. De maildienst weigert verzending vanuit een andere mailbox. |
| Vóór uitbreiding naar meer bedrijven | Hoofdbeheer en technisch beheer | Een medewerker ziet alleen de eigen dossiers en uren. Een extra calculatierecht geeft toegang tot de gekozen calculaties. Het intrekken van dat recht werkt ook op een geopend tabblad. |
| Bij iedere release | Ontwikkelaar en reviewer | Tests voor de bedrijfsgrens slagen, afhankelijkheden en geheimen worden gecontroleerd en wijzigingen aan inloggen en rechten zijn nagekeken. |
| Elk kwartaal | Technisch beheer en een tweede beheerder | Zij herstellen een project met offerte-pdf en uren uit een afzonderlijke back-up en oefenen het pauzeren van verzending en import. |

Voor accounts van hoofdbeheerders heeft een phishingbestendige passkey voorrang. Bescherm ook de toegang tot de domeinregistratie en DNS bij Cloud86. Stel een buiten het dashboard bereikbaar meldadres in, zodat de beheerder ook bij uitval bericht krijgt. [Passkeys met Microsoft Entra](https://learn.microsoft.com/en-us/entra/identity/authentication/how-to-deploy-phishing-resistant-passwordless-authentication)

MFA, productiealarmering, beperkte Microsoft 365-toestemming en een geslaagde herstelproef zijn afzonderlijk te bevestigen met de beheerders van de betreffende diensten.
