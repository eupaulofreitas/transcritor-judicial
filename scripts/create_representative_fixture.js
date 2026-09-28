/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const ffmpeg = require('@ffmpeg-installer/ffmpeg');

async function main() {
  const outputDir = path.resolve(__dirname, '../tests/fixtures');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const speechWav = path.join(outputDir, 'synthetic_representative_speech.wav');
  const targetMp4 = path.join(outputDir, 'synthetic_representative_5min.mp4');

  console.log('1. Synthesizing spoken audio tracks via PowerShell SAPI...');
  const psScript = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SetOutputToWaveFile('${speechWav.replace(/\\/g, '\\\\')}')
$synth.Speak('Início da gravação de teste técnico. Esta é uma transmissão sintética para validação forense.')
$synth.Speak('Primeiro bloco de fala: o objetivo deste ensaio é verificar o streaming contínuo via HTTP Range e conformidade de tamanho.')
$synth.Speak('Segundo bloco de fala: observamos que arquivos de mídia superiores a trinta megabytes necessitam de fragmentação em blocos seguros.')
$synth.Speak('Terceiro bloco de fala: a transcrição e a descrição visual ocorrem de forma paralela e estruturada no ambiente em nuvem.')
$synth.Speak('Conclusão do ciclo de fala sintética de homologação.')
$synth.Dispose()
`;

  const psResult = spawnSync('powershell', ['-NoProfile', '-Command', psScript], { encoding: 'utf-8' });
  if (psResult.error || psResult.status !== 0) {
    console.warn('PowerShell SAPI warning:', psResult.stderr || psResult.error);
  }

  console.log('2. Generating representative 5m20s video with dynamic visual changes and audio >= 30 MB...');
  const ffmpegPath = ffmpeg.path;
  const duration = 320; // 5 minutes 20 seconds

  // Video filter: testsrc2 (colors, countdown, motion, noise) with hue modulation
  // and drawbox with moving coordinates to guarantee distinct visual events.
  const videoFilter = `testsrc2=size=1280x720:rate=25:duration=${duration},hue=s='sin(2*PI*t/15)':h='t*10',drawbox=x='mod(t*60,1000)':y='100+150*sin(t*0.5)':w=200:h=120:color=yellow@0.8:t=fill`;

  // Audio: combine speech on loop + 440Hz periodic beep
  const hasWav = fs.existsSync(speechWav) && fs.statSync(speechWav).size > 1000;
  const audioFilter = hasWav
    ? `[1:a]aloop=loop=-1:size=2e+09[speech];sine=frequency=330:beep_factor=4:sample_rate=48000:duration=${duration}[beep];[speech][beep]amix=inputs=2:duration=first[outa]`
    : `sine=frequency=440:beep_factor=4:sample_rate=48000:duration=${duration}`;

  const args = [
    '-y',
    '-f', 'lavfi',
    '-i', videoFilter,
  ];

  if (hasWav) {
    args.push('-stream_loop', '-1', '-i', speechWav);
    args.push('-filter_complex', audioFilter);
    args.push('-map', '0:v');
    args.push('-map', '[outa]');
  } else {
    args.push('-f', 'lavfi', '-i', audioFilter);
    args.push('-map', '0:v');
    args.push('-map', '1:a');
  }

  // Target size >= 30 MB (e.g. 35-38 MB)
  // 320s at 850k video + 128k audio = ~39 MB
  args.push(
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-b:v', '850k',
    '-maxrate', '1000k',
    '-bufsize', '2000k',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-ar', '48000',
    '-t', String(duration),
    '-movflags', '+faststart',
    targetMp4
  );

  console.log(`Executing ffmpeg with duration=${duration}s...`);
  const ffResult = spawnSync(ffmpegPath, args, { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 });

  if (ffResult.status !== 0) {
    console.error('FFmpeg failed:', ffResult.stderr);
    process.exit(1);
  }

  const stat = fs.statSync(targetMp4);
  const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
  console.log(`Representative test fixture created successfully!`);
  console.log(`Path: ${targetMp4}`);
  console.log(`Size: ${stat.size} bytes (${sizeMb} MB)`);
  console.log(`Duration: 5m20s (320 seconds)`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
