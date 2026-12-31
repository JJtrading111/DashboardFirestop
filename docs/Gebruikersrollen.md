# Gebruikersrollen

Open **Beheer → Gebruikersrollen** als hoofdbeheerder. Het systeem bevat zeventien standaardrollen. Hoofdbeheerder is beschermd. De oorspronkelijke beheerder behoudt altijd toegang.

## Een rol instellen

1. Maak een rol aan, begin met een bestaande rol of dupliceer een rol. Geef de rol een naam, kleur en omschrijving.
2. Kies bij **Kan zien** welke pagina’s en onderdelen van de Controlekamer iemand ziet.
3. Kies bij **Mag doen** de handelingen en de financiële gegevens die iemand nodig heeft. Het bekijken van een project kan bijvoorbeeld zonder de inkoopprijzen te tonen.
4. Stel bij **Gegevens en bedrijven** het bereik per onderdeel in. Controleer de melding over inactieve rechten. Voor het archief is bijvoorbeeld ook toegang tot Offertes nodig.
5. Bekijk de gevolgen voor gebruikers en bedrijven. Bevestig de wijziging. Via de **Rechtenmatrix** kun je meerdere rollen tegelijk wijzigen.

## Een gebruiker uitnodigen

Ga naar **Beheer → Gebruikers → Gebruiker uitnodigen**. Kies de rol en het hoofdbedrijf. Klik daarna op **Alle bedrijven** om diezelfde rol bij elk huidig bedrijf toe te wijzen. Je krijgt deze keuze alleen als je de rol voor alle bedrijven mag toewijzen. Klik op een afzonderlijk bedrijf om weer één bedrijf te kiezen.

De uitnodigingslink bewaart de bedrijven die bij het aanmaken bestonden. Een nieuwe link voor dezelfde uitnodiging behoudt die selectie. Verwijder je een van deze bedrijven, dan wordt de openstaande link ingetrokken. De bereikinstellingen van de rol blijven gelden, ook voor onderdelen die alleen bij het hoofdbedrijf horen of die automatisch voor nieuwe bedrijven gelden.

## Rollen combineren

Open **Gebruikers** binnen Gebruikersrollen of kies **Rollen en uitzonderingen** bij een gebruiker in Beheer. Wijs per bedrijf één of meer rollen toe. Een medewerker kan bij het ene bedrijf projectleider zijn en bij het andere bedrijf alleen inzage hebben.

| Bereik | Werking |
|---|---|
| Geen toegang | Deze rol geeft voor dit onderdeel geen rechten. |
| Alleen eigen | Alleen eigen gegevens volgens de koppeling in het onderdeel. Een naam alleen is onvoldoende om een oud project aan een gebruiker te koppelen. |
| Eigen bedrijf | Geldt bij toewijzing aan het hoofdbedrijf van de gebruiker. |
| Geselecteerde bedrijven | Geldt bij ieder bedrijf waar je deze rol toewijst. |
| Alle bedrijven | Geldt voor dit onderdeel ook buiten de expliciete toewijzingen, inclusief nieuwe bedrijven. |

Per bedrijf worden de rechten gecombineerd. Per onderdeel geldt het ruimste toepasselijke bereik van de rollen die daar rechten aan bijdragen. Houd hier rekening mee bij het combineren van bijvoorbeeld eigen en bedrijfsbrede projecttoegang. Controleer bijzondere combinaties via **Bekijken als gebruiker**.

**Rol volgen** gebruikt de gecombineerde rechten. **Toestaan** en **Blokkeren** leggen per bedrijf een persoonlijke keuze vast. De pagina en de noodzakelijke bovenliggende rechten blijven vereist. **Herstellen naar standaardrol** verwijdert alle persoonlijke uitzonderingen bij alle bedrijven van die gebruiker. Controleer de getoonde wijzigingen voordat je bevestigt.

## Bestaande accounts en controle

- Bestaande accounts houden hun huidige instellingen totdat een beheerder de toewijzing of de rechten van hun standaardrol wijzigt. Afwijkende instellingen kunnen als persoonlijke uitzonderingen meekomen. Controleer die bij de eerste wijziging.
- Een gedelegeerde beheerder kan geen eigen rol wijzigen of bevoegdheden doorgeven die buiten de eigen rechten en bedrijven vallen. Gebruikersrollen beheren en rollen toewijzen zijn afzonderlijke bevoegdheden.
- Hoofdbeheer kan de laatste 250 wijzigingen bekijken. **Bekijken als gebruiker** is een alleen-lezen overzicht met menu’s, bevoegdheden en voorbeelden van bij het dashboard bekende dossiers. Het opent geen andere sessie en synchroniseert geen externe calculaties.
- Ontkoppel gebruikers en trek geldige uitnodigingen in voordat je een rol archiveert. Alleen eigen rollen zijn te verwijderen.
- Het klantenbestand, de bronnen en de standaardartikelen zijn gedeeld. Geef beheer daarvan alleen aan medewerkers die de gedeelde gegevens mogen wijzigen. Bugmeldingen en de DV-offerteteksten blijven voorbehouden aan hoofdbeheer. Er zijn geen zelfstandige verwijderacties toegevoegd voor offertes en uitvoeringsprojecten.
- Controleer gevoelige informatie in zelf geüploade documenten en vrije tekst apart. De prijsrechten filteren gestructureerde velden en de daarvoor ingerichte documenten.

## Vóór ingebruikname

Controleer het dashboard en de Calculator samen in een besloten testomgeving. Gebruik minimaal twee bedrijven, een bestaande gebruiker met uitzonderingen, een medewerker met twee rollen en een gebruiker met alleen inzage. Vergelijk ook de toegang tot uren, bijlagen, prijzen, de daadwerkelijke Calculator en eerder aangemaakte dossiers. Controleer na het intrekken van een recht een al geopende sessie. De wijzigingen aan de koppeling in beide toepassingen horen bij dezelfde uitrol.
