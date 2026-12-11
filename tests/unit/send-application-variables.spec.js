const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

// /api/send-application : quatre valeurs (sender, finalRecipient, finalSubject, htmlContent) étaient utilisées sans jamais être
// déclarées depuis le 28/08/2026 ; chaque envoi tombait en ReferenceError, attrapée, et le candidat voyait « Échec de l'envoi ».
// Test statique (la route dépend de Resend et de Supabase) : chaque nom utilisé par resend.emails.send est déclaré AVANT l'appel.

const chemin = path.join(__dirname, "..", "..", "src", "app", "api", "send-application", "route.js");
const source = fs.readFileSync(chemin, "utf8").replace(/\r\n/g, "\n");
const appel = source.indexOf("resend.emails.send(");

test.describe("/api/send-application — valeurs de l'e-mail", () => {
  test("l'appel d'envoi existe", () => {
    expect(appel).toBeGreaterThan(0);
  });

  for (const nom of ["sender", "finalRecipient", "finalSubject", "htmlContent"]) {
    test(`« ${nom} » est déclaré avant d'être envoyé à Resend`, () => {
      const declaration = source.search(new RegExp(`\\b(const|let|var)\\s+${nom}\\b`));
      expect(declaration, `${nom} n'est jamais déclaré`).toBeGreaterThan(-1);
      expect(declaration, `${nom} est déclaré après l'envoi`).toBeLessThan(appel);
    });
  }

  test("le destinataire suit la même règle de bac à sable que /api/postuler", () => {
    expect(source).toMatch(/const finalRecipient = testRecipient \|\| recipientEmail;/);
    expect(source).toMatch(/RESEND_TEST_RECIPIENT/);
  });

  test("le nom, l'adresse et le message du candidat sont échappés dans le HTML envoyé au recruteur", () => {
    expect(source).toMatch(/echapperHtml\(message\)/);
    expect(source).toMatch(/echapperHtml\(candidateName\)/);
    expect(source).toMatch(/echapperHtml\(candidateEmail\)/);
  });

  // Exécution réelle du bloc qui prépare l'e-mail (de « echapperHtml » à « finalRecipient »), avec des valeurs d'exemple.
  const debut = source.indexOf("const echapperHtml");
  const finTexte = "const finalRecipient = testRecipient || recipientEmail;";
  const fin = source.indexOf(finTexte) + finTexte.length;
  const preparer = (entrees, env) => {
    const bloc = source.slice(debut, fin);
    const fabrique = new Function("subject", "message", "candidateName", "candidateEmail", "recipientEmail", "process", `${bloc}\nreturn { sender, finalRecipient, finalSubject, htmlContent };`);
    return fabrique(entrees.subject, entrees.message, entrees.candidateName, entrees.candidateEmail, entrees.recipientEmail, { env });
  };
  const exemple = { subject: "", message: "", candidateName: "Awa Diop", candidateEmail: "awa@example.com", recipientEmail: "rh@entreprise.sn" };

  test("le bloc s'exécute sans erreur et produit les quatre valeurs (production)", () => {
    expect(debut).toBeGreaterThan(0);
    const r = preparer(exemple, { NODE_ENV: "production" });
    expect(r.sender).toBe("Facilite <noreply@ffacilite.com>");
    expect(r.finalRecipient).toBe("rh@entreprise.sn");
    expect(r.finalSubject).toBe("Candidature de Awa Diop via Facilite");
    expect(r.htmlContent).toContain("Awa Diop");
    expect(r.htmlContent).toContain("awa@example.com");
  });

  test("hors production, sans domaine vérifié, l'envoi est redirigé vers l'adresse de test", () => {
    const r = preparer(exemple, { NODE_ENV: "development", RESEND_TEST_RECIPIENT: "test@example.com" });
    expect(r.sender).toContain("onboarding@resend.dev");
    expect(r.finalRecipient).toBe("test@example.com");
    const sansTest = preparer(exemple, { NODE_ENV: "development" });
    expect(sansTest.finalRecipient).toBe("rh@entreprise.sn");
  });

  test("l'objet et le message du candidat sont repris, le HTML est échappé", () => {
    const r = preparer({ ...exemple, subject: "Candidature comptable", message: "Bonjour <script>alert(1)</script> & merci", candidateName: "<b>Awa</b>" }, { NODE_ENV: "production" });
    expect(r.finalSubject).toBe("Candidature comptable");
    expect(r.htmlContent).toContain("Bonjour &lt;script&gt;alert(1)&lt;/script&gt; &amp; merci");
    expect(r.htmlContent).not.toContain("<script>");
    const sansMessage = preparer({ ...exemple, candidateName: "<b>Awa</b>" }, { NODE_ENV: "production" });
    expect(sansMessage.htmlContent).toContain("&lt;b&gt;Awa&lt;/b&gt;");
    expect(sansMessage.htmlContent).not.toContain("<b>Awa</b>");
  });

  test("l'objet par défaut nomme le candidat", () => {
    expect(source).toMatch(/subject \|\| `Candidature de \$\{candidateName\} via Facilite`/);
  });
});
