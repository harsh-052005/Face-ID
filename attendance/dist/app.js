'use strict';
const el = id => document.getElementById(id);
const video = el('video');
let enrolling = false, stream, models, busy = false;
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('register-attendance', 2);
  request.onblocked = () => {
    el('message').textContent = 'Close other attendance tabs to finish updating this database.';
  };
  request.onupgradeneeded = event => {
    const db = request.result;
    const history = db.createObjectStore('checkins', {keyPath:'entryId', autoIncrement:true});
    const people = event.oldVersion === 0
      ? db.createObjectStore('people', {keyPath:'id'})
      : request.transaction.objectStore('people');
    people.createIndex('faceId', 'faceId', {unique:true});
    if (event.oldVersion === 0) return;
    // The version-change transaction commits the old records and new IDs together.
    const profiles = people.openCursor();
    profiles.onsuccess = () => {
      const cursor = profiles.result;
      if (!cursor) return;
      cursor.update({...cursor.value, faceId:crypto.randomUUID()});
      cursor.continue();
    };
    const oldVisits = request.transaction.objectStore('visits').openCursor();
    oldVisits.onsuccess = () => {
      const cursor = oldVisits.result;
      if (cursor) {
        history.add(cursor.value);
        cursor.continue();
      } else {
        db.deleteObjectStore('visits');
      }
    };
  };
  request.onsuccess = () => {
    request.result.onversionchange = () => request.result.close();
    resolve(request.result);
  };
  request.onerror = () => reject(request.error);
});
async function access(store, operation, value) {
  const db = await database;
  return new Promise((resolve,reject) => {
    const tx = db.transaction(store, operation === 'getAll' ? 'readonly' : 'readwrite');
    const table = tx.objectStore(store);
    const request = operation === 'getAll' ? table.getAll() : table[operation](value);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || request.error);
  });
}
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
async function removeVisit(visit) {
  if (!confirm('Delete the check-in for ' + visit.name + ' at ' + new Date(visit.time).toLocaleString() + '?')) return;
  try {
    await access('checkins','delete',visit.entryId);
    await render();
    el('message').textContent = 'Check-in deleted for ' + visit.name + '.';
  } catch (error) {
    el('message').textContent = 'Could not delete the check-in. ' + error.message;
  }
}
async function render() {
  const now = new Date();
  el('date').textContent = now.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'});
  const profiles = enrolling;
  const entries = await access(profiles ? 'people' : 'checkins','getAll');
  if (enrolling !== profiles) return;
  entries.sort(profiles ? (a,b) => a.name.localeCompare(b.name) : (a,b) => b.time-a.time || b.entryId-a.entryId);
  el('count').textContent = entries.length;
  const records = el('records');
  records.replaceChildren();
  if (!entries.length) records.append(element('p',profiles ? 'No faces enrolled yet.' : 'No check-ins recorded yet.'));
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'row';
    const details = element('div', '');
    details.append(element('b',entry.name),element('small','Student or staff ID · ' + entry.id));
    row.append(details);
    if (profiles) {
      details.append(element('small','Face ID · ' + entry.faceId));
    } else {
      details.append(element('small',new Date(entry.time).toLocaleString()));
      const remove = element('button','Delete');
      remove.className = 'remove';
      remove.setAttribute('aria-label','Delete check-in for ' + entry.name);
      remove.onclick = () => removeVisit(entry);
      row.append(remove);
    }
    records.append(row);
  }
}
function sync() {
  el('capture').textContent = busy ? 'Working…' : !stream ? 'Start camera' : enrolling ? 'Save face template' : 'Mark attendance';
  for (const id of ['capture','stop','check','enroll','person','identifier','consent']) el(id).disabled = busy;
  el('stop').hidden = !stream;
  video.hidden = !stream;
  el('offline').hidden = !!stream;
}
function stop() {
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  sync();
}
function mode(value) {
  enrolling = value;
  el('heading').textContent = value ? 'Enrollment database' : 'Attendance register';
  el('listTitle').textContent = value ? 'Enrolled faces' : 'Check-in history';
  el('actionTitle').textContent = value ? 'Enroll a person' : 'Mark attendance';
  refresh();
  el('form').hidden = !value;
  el('check').setAttribute('aria-pressed',String(!value));
  el('enroll').setAttribute('aria-pressed',String(value));
  el('message').textContent = value ? 'Enter your details, then face the camera to enroll.' : 'Face the camera alone to mark your attendance.';
  sync();
}
async function capture() {
  if (!stream) {
    stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
    video.srcObject = stream;
    try { await video.play(); } catch (error) { stop(); throw error; }
    return 'Camera ready. Center your face in the guide.';
  }
  const name = el('person').value.trim(), id = el('identifier').value.trim().toUpperCase();
  if (enrolling && (!name || !id || !el('consent').checked)) return 'Enter your name and ID and confirm consent first.';
  const people = await access('people','getAll');
  if (!enrolling && !people.length) return 'Enroll a person before checking in.';
  if (enrolling && people.some(p => p.id === id)) return 'This ID is already enrolled.';
  el('message').textContent = 'Reading face…';
  const nets = faceapi.nets;
  models ??= Promise.all([nets.tinyFaceDetector,nets.faceLandmark68TinyNet,nets.faceRecognitionNet].map(net => net.loadFromUri('./models'))).catch(error => {models = null; throw error;});
  await models;
  const faces = await faceapi.detectAllFaces(video,new faceapi.TinyFaceDetectorOptions()).withFaceLandmarks(true).withFaceDescriptors();
  if (faces.length !== 1) return faces.length ? 'Only one person should be in view. Try again.' : 'No face found. Face the camera in good light and try again.';
  const descriptor = Array.from(faces[0].descriptor);
  const matches = people.map(person => ({person,distance:faceapi.euclideanDistance(descriptor,person.descriptor)})).sort((a,b) => a.distance-b.distance);
  const best = matches[0];
  if (enrolling) {
    if (best?.distance < 0.48) return 'This face appears to be enrolled already.';
    await access('people','add',{id,name,descriptor,faceId:crypto.randomUUID()});
    el('person').value = el('identifier').value = '';
    el('consent').checked = false;
    await render();
    return name + ' is enrolled. You can now mark attendance.';
  }
  if (best.distance >= 0.48 || (matches[1] && matches[1].distance-best.distance < 0.05)) return 'No clear match. Try again in better light.';
  const now = new Date(), person = best.person;
  await access('checkins','add',{id:person.id,name:person.name,time:now.getTime()});
  await render();
  return 'Checked in · ' + person.name;
}
el('capture').onclick = async () => {
  busy = true; sync();
  try { el('message').textContent = await capture(); }
  catch (error) { el('message').textContent = error.name === 'NotAllowedError' ? 'Allow camera access in your browser and try again.' : 'Could not finish. ' + error.message; }
  finally { busy = false; sync(); }
};
el('check').onclick = () => mode(false);
el('enroll').onclick = () => mode(true);
el('stop').onclick = () => {stop(); el('message').textContent = 'Camera stopped.';};
window.addEventListener('pagehide',stop);
function refresh() { render().catch(() => {el('message').textContent = 'Browser storage is unavailable. Enable it to use this station.';}); }
refresh();
setInterval(refresh,30000);
