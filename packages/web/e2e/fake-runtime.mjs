// A stand-in for the Donka Runtime in the browser journey: the rules document and evaluate routes,
// behind the same token header. Its decision returns a reason that must never reach the page.
// It also receives webhook deliveries at /hooks and lists them back on GET /hooks, and stands in
// for Studio's intake route (DNK-93), listing the requests back on GET /intake.
import { createServer } from 'node:http';
import process from 'node:process';
const contract = {
  type: 'object',
  required: ['sector', 'salary', 'domiciled', 'loan'],
  'x-donka': {
    form: {
      title: { en: 'Salary loan', fr: 'Prêt aux salariés' },
      // Studio's portal entry (DNK-103): the catalogue lists the decision with nothing set in Fieldkit.
      catalogue: {
        section: { en: 'Individuals', fr: 'Particuliers' },
        order: 1,
        summary: { en: 'For salaried employees', fr: 'Pour les salariés' },
        minutes: 2,
      },
      steps: [
        {
          title: { en: 'Your job', fr: 'Votre emploi' },
          fields: ['phone', 'sector', 'company', 'salary', 'domiciled'],
        },
        { title: { en: 'Your loan', fr: 'Votre prêt' }, fields: ['loan.amount', 'loan.months'] },
      ],
      result: {
        field: 'outcome',
        values: {
          approve: {
            outcome: 'favourable',
            text: {
              en: 'Your request looks eligible. Indicative, it does not commit the bank.',
              fr: 'Votre demande semble éligible. Résultat indicatif, il n’engage pas la banque.',
            },
            documents: [
              { en: 'Last three payslips', fr: 'Trois derniers bulletins de paie' },
              { en: 'Irrevocable salary transfer certificate', fr: 'Attestation de virement irrévocable du salaire' },
              { en: 'Valid identity document', fr: 'Pièce d’identité valide' },
            ],
          },
          decline: { outcome: 'unfavourable' },
        },
      },
    },
  },
  properties: {
    // Identifies the applicant: asked only when an agent fills the form with them (DNK-93).
    phone: {
      type: 'string',
      'x-donka': { label: { en: 'Client’s phone', fr: 'Téléphone du client' }, identifier: true },
    },
    sector: {
      type: 'string',
      enum: ['public', 'private'],
      'x-donka': {
        label: { en: 'Employer', fr: 'Employeur' },
        options: {
          public: { en: 'Public sector', fr: 'Secteur public' },
          private: { en: 'Private sector', fr: 'Secteur privé' },
        },
      },
    },
    // Asked only of private-sector applicants (DNK-102), as Studio writes it.
    company: {
      type: 'string',
      'x-donka': {
        label: { en: 'Company name', fr: 'Nom de l’entreprise' },
        when: { field: 'sector', equals: 'private' },
      },
    },
    salary: {
      type: 'number',
      minimum: 0,
      'x-donka': { label: { en: 'Net monthly salary (GNF)', fr: 'Salaire net mensuel (GNF)' } },
    },
    domiciled: {
      type: 'boolean',
      'x-donka': {
        label: {
          en: 'Salary paid into this bank for 3 months or more',
          fr: 'Salaire domicilié dans la banque depuis 3 mois ou plus',
        },
      },
    },
    loan: {
      type: 'object',
      required: ['amount', 'months'],
      properties: {
        amount: {
          type: 'number',
          minimum: 1,
          maximum: 500000000,
          'x-donka': { label: { en: 'Amount (GNF)', fr: 'Montant (GNF)' } },
        },
        months: {
          type: 'integer',
          minimum: 1,
          maximum: 36,
          'x-donka': { label: { en: 'Term (months)', fr: 'Durée (mois)' } },
        },
      },
    },
  },
};
contract.allOf = [
  { if: { required: ['sector'], properties: { sector: { const: 'private' } } }, then: { required: ['company'] } },
];
const deliveries = [];
const requests = [];
createServer((req, res) => {
  if (req.url === '/intake') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(requests));
    return;
  }
  if (req.url === '/api/v1/intake/requests') {
    if (req.headers.authorization !== 'Bearer dnk_dl_demo') {
      res.writeHead(401).end();
      return;
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const request = JSON.parse(body);
      requests.push(request);
      const id = `req-${String(requests.length)}`;
      res
        .writeHead(201, { 'content-type': 'application/json' })
        .end(JSON.stringify({ id, link: `http://127.0.0.1:8099/studio/${request.locale}/projects/request/?r=${id}` }));
    });
    return;
  }
  if (req.url === '/hooks') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(deliveries));
      return;
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      deliveries.push({ signature: req.headers['fieldkit-signature'], body: JSON.parse(body) });
      res.writeHead(204).end();
    });
    return;
  }
  if (req.headers['x-access-token'] !== 'dnk_rt_demo') {
    res.writeHead(401).end();
    return;
  }
  if (req.url === '/api/rules/credit') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        paths: {
          '/evaluate/pret-salarie.json': {
            post: {
              'x-gorules': { hasInputSchema: true },
              requestBody: { content: { 'application/json': { schema: { properties: { context: contract } } } } },
            },
          },
        },
      }),
    );
    return;
  }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const ctx = JSON.parse(body).context;
    const ok = ctx.domiciled && ctx.loan.months <= (ctx.sector === 'public' ? 36 : 24);
    res.writeHead(200, { 'content-type': 'application/json', 'x-decision-id': 'd-1' }).end(
      JSON.stringify({
        details: { releaseId: 'r1' },
        result: { outcome: ok ? 'approve' : 'decline', reason: 'secret' },
      }),
    );
  });
}).listen(Number(process.env.PORT ?? 8099), '127.0.0.1');
