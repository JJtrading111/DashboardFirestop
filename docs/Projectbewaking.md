# Projectbewaking voor MSGroup

**Toon beheer in de Controlekamer de verwachte winst bij oplevering.** Zet verliesgevende projecten en onvolledige ramingen bovenaan.

Dit voorstel is gebaseerd op de lokale code. Werkelijke verliezen zijn niet onderzocht.

## Werkwijze en risico’s vóór invoering

| Stap | Wat het systeem nu doet | Wat beheer kan missen |
|---|---|---|
| Van offerte naar project | Een orderbestand volstaat om na akkoord verder te gaan. Het project haalt de calculatie opnieuw op. | De bestelling kan afwijken van de calculatie. |
| Planning en uitvoering | De instelbare grenzen staan standaard op 80% voor de urenmelding en 150% voor planning. | Bij 60% urenverbruik en 50% voortgang komt nog geen waarschuwing. |
| Projectresultaat | De prognose trekt het materiaalbudget, geboekte arbeid en actieve meerwerkkosten af. De urenkaart gebruikt de begrote uren als prognose. | Resterende arbeid, werkelijk materiaalverbruik en overige kosten ontbreken in het verwachte eindresultaat. |
| Meerwerk en facturatie | Actief meerwerk telt mee in de omzet. Facturatie rekent met de oorspronkelijke aanneemsom. | De winst kan te hoog lijken en het nog te factureren bedrag te laag. |
| Afronding | Afsluiten kan zonder financiële eindcontrole. | Ontbrekende uren, leveranciersfacturen en laatste verkooptermijnen blijven mogelijk liggen. |

## Voorstel voor de berekening

**Verwachte omzet** is de aanneemsom plus goedgekeurd meerwerk min afgesproken minderwerk. Toon onbevestigd meerwerk apart, maar tel de onvermijdelijke kosten direct mee.

**Verwachte eindkosten** zijn geboekte kosten plus openstaande bestellingen en opdrachten plus het resterende werk dat nog niet is geboekt of besteld. Koppel facturen aan orders en uren aan werkposten om dubbeltelling te voorkomen.

**Verwachte projectwinst** is verwachte omzet min eindkosten. Deel de winst door de omzet voor de marge, tenzij de omzet nul is. Reken met kostprijzen exclusief btw en vermeld welke algemene kosten meetellen.

### Rekenvoorbeeld tijdens de uitvoering

Fictief project met een aanneemsom van € 100.000 en een oorspronkelijk kostenbudget van € 85.000. Van € 6.000 actief meerwerk is € 2.000 bevestigd. De € 3.000 meerwerkkosten staan los van de overige posten.

| Post | Huidige berekening | Voorstel bij oplevering |
|---|---:|---:|
| Omzet inclusief meetellend meerwerk | € 106.000 | € 102.000 |
| Arbeid tegen € 55 per uur | € 33.000 voor 600 uur | € 60.500 voor 600 gewerkte en 500 resterende uren |
| Materiaal | € 25.000 begroot | € 29.000 waarvan € 18.000 geboekt, € 7.000 besteld en € 4.000 nog nodig |
| Overige kosten | Buiten de berekening | € 6.000 |
| Meerwerkkosten | € 3.000 | € 3.000 |
| **Verwachte winst** | **€ 45.000** | **€ 3.500** |
| **Marge** | **42,5%** | **3,4%** |

De winstverwachting ligt € 11.500 onder de oorspronkelijke € 15.000. Bij € 70.000 gefactureerd resteert € 32.000 aan contractwaarde om te factureren. Als daarvan € 60.000 is betaald, staat daarnaast € 10.000 aan facturen open.

## Wat beheer altijd moet kunnen zien

Geef hoofdbeheer alle bedrijven en bedrijfsbeheer het eigen bedrijf, onafhankelijk van bewerkrechten. Toon startwinst, prognose, verschil in euro’s, marge, onbevestigd meerwerk, nog te factureren bedragen en achterstallige betalingen. Bereken de groepsmarge uit totale winst en omzet.

Toon per project de verantwoordelijke, voortgang, uren, kosten per soort en eerstvolgende actie. Laat beheer doorklikken naar de boekingen. Herbereken na iedere boeking en bewaar weekstanden. Ontbreekt een tarief, begroting of raming? Toon **onvolledig** met de laatste betrouwbare stand en datum. Vermeld hoeveel projecten buiten de actuele totalen vallen.

## Controlepunten in de werkweek

1. **Voor de start** controleert de projectleider het orderbedrag, de calculatievariant en de planning. Leg de oorspronkelijke begroting vast. Laat wijzigingen apart goedkeuren met reden en naam.
2. **Dagelijks** controleert de uitvoerder ontbrekende uren, materiaalbonnen en afwijkend werk. Registreer meerwerk met foto, prijs, verantwoordelijke en klantakkoord. Verbind iedere goedgekeurde regel aan een factuur of termijn.
3. **Wekelijks** actualiseert de projectleider de resterende uren en inkopen per werkpost. Meet bijvoorbeeld geplaatste vierkante meters of afgewerkte doorvoeringen. Vergelijk met de begrote hoeveelheid en de beschikbare uren.
4. **Bij afwijkingen** krijgt de projectleider een taak. Voorgestelde meldgrenzen zijn 3 procentpunt margeverlies, 10 procentpunt meer urenverbruik dan voortgang of een raming ouder dan zeven dagen. Bij verwacht verlies krijgt beheer direct een melding. Vraag boven 100% urenbudget vooraf toestemming voor extra planning. Gewerkte uren moeten altijd geregistreerd kunnen worden.
5. **Na oplevering** controleert administratie alle kosten, creditnota’s, meerwerk en eindfacturen. Houd technisch gereed, financieel afgesloten en volledig betaald apart. Vergelijk bij afsluiting de uitkomst met de startbegroting en de laatste prognose.

## Eerste stap

Controleer met projectleiding en administratie één lopend en één afgerond project per bedrijf op ontbrekende en dubbele boekingen. Gebruik de order, urenstaten, inkoopfacturen en meerwerkafspraken.

De huidige berekening is gecontroleerd in `public/project-page.mjs` en `test/project-finances.test.mjs`. De onderliggende workflow staat in `steel/workflow.mjs`, `steel/purchase-orders.mjs`, `server.mjs`, `uren/project-metrics.mjs` en `uren/db/planning-budget.mjs`.
