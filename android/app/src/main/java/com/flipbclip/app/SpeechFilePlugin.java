package com.flipbclip.app;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;

/** Turns text into a sound file with the phone's own text-to-speech engine, for Voice Maker. */
@CapacitorPlugin(name = "SpeechFile")
public class SpeechFilePlugin extends Plugin {

    private interface Ready {
        void run(TextToSpeech engine);
    }

    private TextToSpeech tts;
    private boolean ready = false;

    /** Starts the engine the first time it is needed. Always runs on the main thread. */
    private void withEngine(PluginCall call, Ready next) {
        getActivity()
            .runOnUiThread(() -> {
                if (ready) {
                    next.run(tts);
                    return;
                }
                if (tts != null) tts.shutdown();
                tts = new TextToSpeech(getContext(), status -> {
                    // The callback can arrive before the constructor returns, so continue on the next loop turn.
                    getBridge()
                        .getWebView()
                        .post(() -> {
                            if (status != TextToSpeech.SUCCESS || tts == null) {
                                call.reject("No text-to-speech engine is available on this device.");
                                return;
                            }
                            ready = true;
                            next.run(tts);
                        });
                });
            });
    }

    @PluginMethod
    public void voices(PluginCall call) {
        withEngine(call, engine -> {
            JSArray out = new JSArray();
            Set<Voice> found = engine.getVoices();
            if (found != null) {
                List<Voice> list = new ArrayList<>(found);
                final String mine = getContext().getResources().getConfiguration().getLocales().get(0).getLanguage();
                Collections.sort(list, (a, b) -> {
                    boolean am = a.getLocale().getLanguage().equals(mine);
                    boolean bm = b.getLocale().getLanguage().equals(mine);
                    if (am != bm) return am ? -1 : 1;
                    int c = a.getLocale().getDisplayName().compareTo(b.getLocale().getDisplayName());
                    return c != 0 ? c : a.getName().compareTo(b.getName());
                });
                String last = "";
                int n = 0;
                for (Voice v : list) {
                    if (v.isNetworkConnectionRequired()) continue;
                    if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    String place = v.getLocale().getDisplayName();
                    n = place.equals(last) ? n + 1 : 1;
                    last = place;
                    JSObject o = new JSObject();
                    o.put("id", v.getName());
                    o.put("name", place + ", voice " + n);
                    out.put(o);
                }
            }
            JSObject result = new JSObject();
            result.put("voices", out);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void synthesize(PluginCall call) {
        final String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("There is no text to speak.");
            return;
        }
        withEngine(call, engine -> {
            final File file;
            try {
                file = File.createTempFile("voice", ".wav", getContext().getCacheDir());
            } catch (IOException e) {
                call.reject("The device is out of storage.");
                return;
            }
            String wanted = call.getString("voice", "");
            Set<Voice> found = engine.getVoices();
            if (found != null) {
                for (Voice v : found) if (v.getName().equals(wanted)) engine.setVoice(v);
            }
            engine.setSpeechRate(call.getFloat("rate", 1f));
            engine.setPitch(call.getFloat("pitch", 1f));
            engine.setOnUtteranceProgressListener(
                new UtteranceProgressListener() {
                    @Override
                    public void onStart(String id) {}

                    @Override
                    public void onDone(String id) {
                        try {
                            JSObject o = new JSObject();
                            o.put("data", Base64.encodeToString(read(file), Base64.NO_WRAP));
                            call.resolve(o);
                        } catch (IOException e) {
                            call.reject("The voice could not be created.");
                        } finally {
                            file.delete();
                        }
                    }

                    @Override
                    @SuppressWarnings("deprecation")
                    public void onError(String id) {
                        file.delete();
                        call.reject("The voice could not be created.");
                    }

                    @Override
                    public void onError(String id, int code) {
                        onError(id);
                    }
                }
            );
            if (engine.synthesizeToFile(text, new Bundle(), file, "flipbclip") != TextToSpeech.SUCCESS) {
                file.delete();
                call.reject("The voice could not be created.");
            }
        });
    }

    private static byte[] read(File file) throws IOException {
        try (FileInputStream in = new FileInputStream(file); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16384];
            int n;
            while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
            return out.toByteArray();
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) tts.shutdown();
        tts = null;
        ready = false;
    }
}
