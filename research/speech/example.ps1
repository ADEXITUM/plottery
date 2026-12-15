# The reference uses Windows' installed offline Russian voice.
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $voice.SelectVoice('Microsoft Irina Desktop')
    $voice.SetOutputToWaveFile((Join-Path $PSScriptRoot '../../local/speech-demo/example.wav'))
    $voice.Speak('Сегодня мы изучаем мышцы плеча. Не путайте сгибание и разгибание. Повторите упражнение пятнадцать раз.')
} finally {
    $voice.Dispose()
}
