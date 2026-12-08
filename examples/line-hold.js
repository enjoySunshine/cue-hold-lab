'use strict';

var Transmuxer = require('../lib/flv/transmuxer.js');
var MP4 = require('../lib/mp4/mp4-generator.js');
var inspect = require('../lib/tools/mp4-inspector.js').inspect;

function walk(boxes, out) {
  var i;
  out = out || [];
  for (i = 0; i < boxes.length; i++) {
    out.push(boxes[i]);
    if (boxes[i].boxes) {
      walk(boxes[i].boxes, out);
    }
  }
  return out;
}

function videoTrack() {
  return {
    id: 1,
    type: 'video',
    duration: 0xffffffff,
    width: 320,
    height: 180,
    sps: [new Uint8Array([0x67, 0x42])],
    pps: [new Uint8Array([0x68, 0xce])],
    baseMediaDecodeTime: 0,
    samples: [{
      duration: 3000,
      size: 12,
      compositionTimeOffset: 0,
      flags: { dependsOn: 2, isDependedOn: 1, hasRedundancy: 0 }
    }]
  };
}

function audioTrack(plan, bmdt) {
  var index = plan.samplerate === 48000 ? 3 : (plan.samplerate === 44100 ? 4 : 5);
  return {
    id: 2,
    type: 'audio',
    duration: 0xffffffff,
    channelcount: 2,
    samplesize: 16,
    audioobjecttype: 2,
    samplingfrequencyindex: index,
    samplerate: plan.samplerate,
    edits: plan.edits,
    baseMediaDecodeTime: bmdt,
    samples: [{ duration: 1024, size: 8 }]
  };
}

function elstOf(trak) {
  var boxes = walk(trak.boxes || []);
  var i;
  for (i = 0; i < boxes.length; i++) {
    if (boxes[i].type === 'elst') return boxes[i];
  }
  return null;
}

function describe(elst) {
  if (!elst) return ['0', '', '', ''];
  return [
    String(elst.edits.length),
    elst.edits.map(function(e) { return e.segmentDuration; }).join(','),
    elst.edits.map(function(e) { return e.mediaTime; }).join(','),
    elst.edits.map(function(e) { return e.mediaRate; }).join(',')
  ];
}

function editText(elst) {
  return describe(elst).join(';');
}

function tfdtOf(bytes) {
  var boxes = walk(inspect(bytes));
  var i;
  for (i = 0; i < boxes.length; i++) {
    if (boxes[i].type === 'tfdt') return boxes[i].baseMediaDecodeTime;
  }
  return '';
}

function row(name, initBytes, moofBytes) {
  var boxes = inspect(initBytes);
  var moov = boxes.filter(function(b) { return b.type === 'moov'; })[0];
  var traks = moov.boxes.filter(function(b) { return b.type === 'trak'; });
  var mvhd = moov.boxes.filter(function(b) { return b.type === 'mvhd'; })[0];
  var video = traks[0];
  var audio = traks[1];
  process.stdout.write([
    name,
    String(initBytes.byteLength),
    String(mvhd.timescale),
    editText(elstOf(video)),
    audio ? editText(elstOf(audio)) : '',
    audio ? String(walk(audio.boxes).filter(function(b) { return b.type === 'mdhd'; })[0].timescale) : '',
    String(video.size),
    audio ? String(audio.size) : '',
    String(tfdtOf(moofBytes))
  ].join('\t') + '\n');
}

var picture = videoTrack();
row('picture', MP4.initSegment([picture]), MP4.moof(1, [picture]));
var pictureTrak = inspect(MP4.initSegment([picture])).filter(function(b) { return b.type === 'moov'; })[0].boxes.filter(function(b) { return b.type === 'trak'; })[0].size;

function line(name, holdMs, mediaStart, playMs, sampleRate, bmdt) {
  var plan = Transmuxer.programHold(holdMs, mediaStart, playMs, sampleRate);
  var audio = audioTrack(plan, bmdt);
  var video = videoTrack();
  var init = MP4.initSegment([video, audio]);
  var moof = MP4.moof(1, [audio]);
  var traks = inspect(init).filter(function(b) { return b.type === 'moov'; })[0].boxes.filter(function(b) { return b.type === 'trak'; });
  if (traks[0].size !== pictureTrak) {
    throw new Error('video trak changed ' + traks[0].size + ' vs ' + pictureTrak);
  }
  if (plan.samplerate !== sampleRate) {
    throw new Error('samplerate moved');
  }
  row(name, init, moof);
}

line('late', 1200, 1600, 3000, 48000, 4800);
line('zero', 0, 0, 1000, 44100, 0);
line('aligned', null, 800, 2000, 32000, 640);
line('wide', 4000, 0, 500, 48000, 9600);
