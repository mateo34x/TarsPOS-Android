// Configuration boundary only. No service registration or network requests.
export function validateMobileConfig(cfg, now = Date.now()) {
  const fail = () => { throw new Error('Invalid or unsupported mobile QA configuration'); };
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) fail();
  const fields = ['environment','product','origin','id','key','expires'];
  if (Object.keys(cfg).length !== fields.length || fields.some(k => !Object.hasOwn(cfg,k))) fail();
  if (cfg.environment !== 'qa' || !['pos','pet'].includes(cfg.product)) fail();
  if (cfg.origin !== 'https://tars-mobile-qa.mateo15rg.workers.dev') fail();
  if (typeof cfg.id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(cfg.id)) fail();
  if (typeof cfg.key !== 'string' || !/^[a-f0-9]{64}$/.test(cfg.key)) fail();
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(cfg.expires) || cfg.expires <= now || cfg.expires-now > 86400000) fail();
  return Object.freeze({...cfg});
}
export function validatePair(pos, pet, now = Date.now()) {
  const a = validateMobileConfig(pos,now), b = validateMobileConfig(pet,now);
  if (a.product !== 'pos' || b.product !== 'pet' || a.id === b.id || a.key === b.key)
    throw new Error('POS and PET require independent QA identities');
  return Object.freeze([a,b]);
}

