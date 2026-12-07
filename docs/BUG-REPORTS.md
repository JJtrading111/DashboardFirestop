# Bugmeldingen

Hoofdbeheer > Bugmeldingen. SQLite-opslag, CSRF, limieten, PNG-preview en handmatige statuswijzigingen. Snapshot is een DOM-rendering; externe iframes worden niet vastgelegd. De gebruiker kan een PNG uploaden of de snapshot verwijderen. 

De optionele nachtelijke analyse gebruikt OPENAI_API_KEY (Railway-secret) en BUG_AI_MODEL. Deze is standaard uitgeschakeld. De omschrijving wordt beperkt geredigeerd; vermeld geen vertrouwelijke gegevens. Screenshots worden niet naar de API gestuurd. Dit is een triage-agent, geen code-reparatieagent. Voor code-reparatie is een aparte geïsoleerde runner met tests, GitHub-credentials en review nodig; publiceer nooit gebruikersgegevens in deze openbare repository. Geen automatische productiecodewijzigingen geactiveerd.

## Reparatierunner

De workflow controleert de ingestelde Amsterdam-tijd ieder kwartier; de wachtrij wordt maximaal eenmaal per kalenderdag opgehaald. Configureer dezelfde willekeurige BUG_REPAIR_TOKEN (minimaal 32 tekens) in Railway en GitHub Actions secrets, plus OPENAI_API_KEY in beide omgevingen. De workflow maakt beperkte frontend-patches, test deze in een container zonder netwerk of credentials, en bewaart de patch privé in het dashboard. Er wordt niet automatisch gemerged of gepubliceerd. Geen screenshots of vrije tekst in openbare GitHub-issues of artifacts. Een mislukte uitvoering kan een volgende dag opnieuw proberen zolang geen resultaat opgeslagen is. De voorgestelde wijziging is niet automatisch bewijs dat de gemelde bug is opgelost.
