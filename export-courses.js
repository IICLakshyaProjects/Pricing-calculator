// Run this once in the browser console on the LIVE pricing page while signed in.
// It downloads courses-data.js; move that file into the views folder.
(async () => {
  if (location.hostname !== 'iic-lakshya-pricing.netlify.app') {
    return console.error('Wrong page. You are on ' + location.href + ' - open https://iic-lakshya-pricing.netlify.app/app and run this there.');
  }
  const user = window.netlifyIdentity && netlifyIdentity.currentUser();
  if (!user) return console.error('Not signed in on this page. Sign in, wait for the pricing page to appear, then run this again.');

  const token = await user.jwt();
  const get = async (q) => {
    const r = await fetch('/.netlify/functions/courses' + q, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
    if (!r.ok) throw new Error('The site refused the request (' + r.status + ') for ' + (q || 'the course list'));
    return r.json();
  };

  const courses = await get('');
  const details = {};
  for (const c of courses) {
    details[c.id] = await get('?id=' + encodeURIComponent(c.id));
    console.log(Object.keys(details).length + ' / ' + courses.length + '  ' + c.title);
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['window.LK_DATA = ' + JSON.stringify({ courses, details }, null, 2) + ';\n'], { type: 'text/javascript' }));
  a.download = 'courses-data.js';
  a.click();
  console.log('Exported ' + courses.length + ' courses');
})();
