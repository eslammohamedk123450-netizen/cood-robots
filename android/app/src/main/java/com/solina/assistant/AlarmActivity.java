package com.solina.assistant;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.media.AudioAttributes;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.Locale;

public class AlarmActivity extends Activity {
    private SpeechRecognizer speechRecognizer;
    private String taskId = "";
    private TextToSpeech textToSpeech;
    private boolean ttsReady = false;
    private boolean alarmDismissed = false;
    private boolean acknowledgementInProgress = false;
    private boolean reminderMode = false;
    private boolean userSpeaking = false;
    private boolean snoozeAcknowledgementPending = false;
    private String spokenPrompt = "";
    private final Handler alarmHandler = new Handler(Looper.getMainLooper());
    private final Runnable acknowledgementTimeout = () -> {
        if (!alarmDismissed && acknowledgementInProgress) {
            if (snoozeAcknowledgementPending) snoozeReminderAndClose();
            else stopAlarm();
        }
    };
    private final Runnable repeatSpokenPrompt = new Runnable() {
        @Override public void run() {
            if (alarmDismissed || isFinishing()) return;
            if (userSpeaking) { alarmHandler.postDelayed(this, 5000L); return; }
            stopWakeWordRecognition();
            pauseAlarmSound();
            speakAlarmPrompt();
        }
    };

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        taskId = getIntent().getStringExtra("task_id");
        if (taskId == null) taskId = "";
        if (getIntent().getBooleanExtra("stop_alarm", false)) { stopAlarm(); return; }
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setPadding(32, 48, 32, 48);
        TextView brand = new TextView(this);
        brand.setText("سولينا");
        brand.setTextSize(32);
        brand.setGravity(Gravity.CENTER);
        layout.addView(brand);
        org.json.JSONObject task = TaskStore.find(this, taskId);
        boolean reminder = task != null && "reminder".equals(task.optString("type"));
        reminderMode = reminder;
        String taskTitle = task == null ? "موعدك" : task.optString("title", "موعدك");
        spokenPrompt = reminder
                ? "أنا سولينا. موعدك دلوقتي: " + taskTitle + ". لما تخلص قولي خلصت، وهسجلها مكتملة."
                : "أنا سولينا. حان وقت الاستيقاظ. صحيت؟ قولي أنا صحيت أو لسه.";
        TextView message = new TextView(this);
        message.setText(task == null ? "حان موعدك" : task.optString("title"));
        message.setTextSize(24);
        message.setGravity(Gravity.CENTER);
        message.setPadding(0, 32, 0, 48);
        layout.addView(message);
        Button stop = new Button(this);
        stop.setText(reminder ? "خلصت — إيقاف التذكير" : "أنا قمت — إيقاف المنبه");
        stop.setOnClickListener(view -> acknowledgeAndStop());
        layout.addView(stop);
        TextView voiceHint = new TextView(this);
        voiceHint.setText(reminder ? "سولينا هتفكرك صوتيًا، وبعدها قولي: خلصت" : "سولينا هتناديكي صوتيًا، وبعدها قولي: أنا صحيت أو لسه");
        voiceHint.setTextSize(16);
        voiceHint.setGravity(Gravity.CENTER);
        layout.addView(voiceHint);
        setContentView(layout);
        Intent audio = new Intent(this, AlarmPlaybackService.class).setAction(AlarmPlaybackService.ACTION_START);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(audio); else startService(audio);
        // Give the native alarm tone a short audible lead-in before SOLINA speaks.
        alarmHandler.postDelayed(this::startSpokenPrompt, 1600L);
    }

    private void startSpokenPrompt() {
        stopWakeWordRecognition();
        pauseAlarmSound();
        if (textToSpeech != null && ttsReady) {
            speakAlarmPrompt();
            return;
        }
        try {
            textToSpeech = new TextToSpeech(this, status -> {
                if (alarmDismissed || isFinishing()) return;
                if (status != TextToSpeech.SUCCESS) {
                    resumeAlarmSound();
                    startWakeWordRecognition();
                    return;
                }
                try {
                    int language = textToSpeech.setLanguage(new Locale("ar", "EG"));
                    if (language < TextToSpeech.LANG_AVAILABLE) language = textToSpeech.setLanguage(new Locale("ar"));
                    if (language < TextToSpeech.LANG_AVAILABLE) {
                        resumeAlarmSound();
                        startWakeWordRecognition();
                        return;
                    }
                    textToSpeech.setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build());
                    textToSpeech.setSpeechRate(0.96f);
                    textToSpeech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String utteranceId) { }
                        @Override public void onDone(String utteranceId) {
                            runOnUiThread(() -> {
                                if (alarmDismissed || isFinishing()) return;
                                if ("solina_alarm_ack".equals(utteranceId)) {
                                    alarmHandler.removeCallbacks(acknowledgementTimeout);
                                    stopAlarm();
                                    return;
                                }
                                if ("solina_alarm_snooze".equals(utteranceId)) {
                                    snoozeReminderAndClose();
                                    return;
                                }
                                if ("solina_alarm_prompt".equals(utteranceId)) {
                                    startWakeWordRecognition();
                                    alarmHandler.removeCallbacks(repeatSpokenPrompt);
                                    alarmHandler.postDelayed(repeatSpokenPrompt, 25000L);
                                }
                            });
                        }
                        @Override public void onError(String utteranceId) {
                            runOnUiThread(() -> {
                                if ("solina_alarm_ack".equals(utteranceId)) { alarmHandler.removeCallbacks(acknowledgementTimeout); stopAlarm(); }
                                else if ("solina_alarm_snooze".equals(utteranceId)) { alarmHandler.removeCallbacks(acknowledgementTimeout); snoozeReminderAndClose(); }
                                else if (!alarmDismissed) {
                                    resumeAlarmSound();
                                    startWakeWordRecognition();
                                }
                            });
                        }
                    });
                    ttsReady = true;
                    speakAlarmPrompt();
                } catch (Exception ignored) {
                    resumeAlarmSound();
                    startWakeWordRecognition();
                }
            });
        } catch (Exception ignored) {
            resumeAlarmSound();
            startWakeWordRecognition();
        }
    }

    private void speakAlarmPrompt() {
        if (textToSpeech == null || !ttsReady || alarmDismissed) {
            resumeAlarmSound();
            startWakeWordRecognition();
            return;
        }
        int result = textToSpeech.speak(spokenPrompt, TextToSpeech.QUEUE_FLUSH, null, "solina_alarm_prompt");
        if (result == TextToSpeech.ERROR) {
            resumeAlarmSound();
            startWakeWordRecognition();
        }
    }

    private void acknowledgeAndStop() {
        if (alarmDismissed || acknowledgementInProgress) return;
        acknowledgementInProgress = true;
        stopWakeWordRecognition();
        alarmHandler.removeCallbacks(repeatSpokenPrompt);
        pauseAlarmSound();
        if (textToSpeech != null && ttsReady) {
            String acknowledgement = reminderMode
                    ? "تمام، سجلت إنك خلصت الموعد. شكرًا."
                    : "تمام، سجلت إنك صحيت. صباح النشاط!";
            int result = textToSpeech.speak(acknowledgement, TextToSpeech.QUEUE_FLUSH, null, "solina_alarm_ack");
            if (result != TextToSpeech.ERROR) {
                alarmHandler.postDelayed(acknowledgementTimeout, 8000L);
                return;
            }
        }
        stopAlarm();
    }

    private void pauseAlarmSound() {
        try { startService(new Intent(this, AlarmPlaybackService.class).setAction(AlarmPlaybackService.ACTION_PAUSE)); }
        catch (Exception ignored) { }
    }

    private void resumeAlarmSound() {
        try { startService(new Intent(this, AlarmPlaybackService.class).setAction(AlarmPlaybackService.ACTION_RESUME)); }
        catch (Exception ignored) { }
    }

    private void stopAlarm() {
        alarmDismissed = true;
        alarmHandler.removeCallbacks(repeatSpokenPrompt);
        alarmHandler.removeCallbacks(acknowledgementTimeout);
        stopWakeWordRecognition();
        if (textToSpeech != null) {
            try { textToSpeech.stop(); textToSpeech.shutdown(); } catch (Exception ignored) { }
            textToSpeech = null;
            ttsReady = false;
        }
        stopService(new Intent(this, AlarmPlaybackService.class));
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(taskId.hashCode());
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(74102);
        AlarmScheduler.cancel(this, taskId);
        TaskStore.recordPendingSync(this, taskId, "completed", 0);
        TaskStore.remove(this, taskId);
        finish();
    }

    private void startWakeWordRecognition() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return;
        try {
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) { }
                @Override public void onBeginningOfSpeech() { userSpeaking = true; alarmHandler.removeCallbacks(repeatSpokenPrompt); }
                @Override public void onRmsChanged(float rmsdB) { }
                @Override public void onBufferReceived(byte[] buffer) { }
                @Override public void onEndOfSpeech() { userSpeaking = false; }
                @Override public void onError(int error) { userSpeaking = false; restartWakeRecognition(); }
                @Override public void onResults(Bundle results) {
                    userSpeaking = false;
                    ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (matches != null) for (String phrase : matches) if (handleReminderVoiceCommand(phrase)) return;
                    restartWakeRecognition();
                }
                @Override public void onPartialResults(Bundle partial) {
                    ArrayList<String> matches = partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (matches != null) for (String phrase : matches) if (handleReminderVoiceCommand(phrase)) return;
                }
                @Override public void onEvent(int eventType, Bundle params) { }
            });
            launchWakeRecognition();
        } catch (Exception ignored) { }
    }

    private boolean handleReminderVoiceCommand(String phrase) {
        if (isStopPhrase(phrase)) {
            runOnUiThread(this::acknowledgeAndStop);
            return true;
        }
        if (reminderMode && isSnoozePhrase(phrase)) {
            runOnUiThread(this::acknowledgeAndSnooze);
            return true;
        }
        return false;
    }

    private boolean isSnoozePhrase(String phrase) {
        String clean = normalizeVoicePhrase(phrase);
        return clean.equals("لسه") || clean.contains("لسه") || clean.contains("بعد شويه")
                || clean.contains("بعد عشر دقايق") || clean.contains("بعد عشر دقائق")
                || clean.contains("فكريني كمان") || clean.contains("ذكريني كمان")
                || clean.contains("اجلي") || clean.contains("مش دلوقتي");
    }

    private String normalizeVoicePhrase(String phrase) {
        return (phrase == null ? "" : phrase.toLowerCase(java.util.Locale.ROOT))
                .replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
                .replace("ى", "ي").replaceAll("[\\p{Punct}]", " ").replaceAll("\\s+", " ").trim();
    }

    private void acknowledgeAndSnooze() {
        if (alarmDismissed || acknowledgementInProgress || !reminderMode) return;
        acknowledgementInProgress = true;
        snoozeAcknowledgementPending = true;
        stopWakeWordRecognition();
        alarmHandler.removeCallbacks(repeatSpokenPrompt);
        pauseAlarmSound();
        if (textToSpeech != null && ttsReady) {
            int result = textToSpeech.speak("تمام، هسيبك دلوقتي وهفكرك كمان عشر دقايق.", TextToSpeech.QUEUE_FLUSH, null, "solina_alarm_snooze");
            if (result != TextToSpeech.ERROR) {
                alarmHandler.postDelayed(acknowledgementTimeout, 8000L);
                return;
            }
        }
        snoozeReminderAndClose();
    }

    private void snoozeReminderAndClose() {
        if (alarmDismissed) return;
        alarmDismissed = true;
        alarmHandler.removeCallbacks(repeatSpokenPrompt);
        alarmHandler.removeCallbacks(acknowledgementTimeout);
        stopWakeWordRecognition();
        if (textToSpeech != null) {
            try { textToSpeech.stop(); textToSpeech.shutdown(); } catch (Exception ignored) { }
            textToSpeech = null;
        }
        long next = System.currentTimeMillis() + 10L * 60L * 1000L;
        AlarmScheduler.cancel(this, taskId);
        TaskStore.setNextFollowUp(this, taskId, next);
        AlarmScheduler.scheduleFollowUp(this, taskId, next);
        TaskStore.recordPendingSync(this, taskId, "active", next);
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(taskId.hashCode());
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(74102);
        stopService(new Intent(this, AlarmPlaybackService.class));
        finish();
    }

    private boolean isStopPhrase(String phrase) {
        String clean = normalizeVoicePhrase(phrase).replace(" ", "");
        return clean.contains("اناقمت") || clean.contains("قمت") || clean.contains("صحيت") || clean.contains("صاحي")
                || clean.contains("خلصت") || clean.contains("انتهيت") || clean.contains("خلاص")
                || clean.contains("وقفت") || clean.contains("وقفي") || clean.contains("اقفلي")
                || clean.contains("اوقفيالمنبه") || clean.contains("اوقفالمنبه")
                || clean.contains("اوقفيالتذكير") || clean.contains("اوقفالتذكير") || clean.contains("بطلي");
    }

    private void launchWakeRecognition() {
        if (speechRecognizer == null || isFinishing()) return;
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ar-EG");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        try { speechRecognizer.startListening(intent); } catch (Exception ignored) { restartWakeRecognition(); }
    }

    private void restartWakeRecognition() {
        if (speechRecognizer == null || isFinishing()) return;
        new android.os.Handler(getMainLooper()).postDelayed(this::launchWakeRecognition, 700);
    }

    private void stopWakeWordRecognition() {
        if (speechRecognizer != null) {
            try { speechRecognizer.cancel(); speechRecognizer.destroy(); } catch (Exception ignored) { }
            speechRecognizer = null;
        }
    }

    @Override protected void onDestroy() {
        alarmHandler.removeCallbacks(repeatSpokenPrompt);
        alarmHandler.removeCallbacks(acknowledgementTimeout);
        if (!alarmDismissed) resumeAlarmSound();
        stopWakeWordRecognition();
        if (textToSpeech != null) {
            try { textToSpeech.stop(); textToSpeech.shutdown(); } catch (Exception ignored) { }
            textToSpeech = null;
        }
        super.onDestroy();
    }
}