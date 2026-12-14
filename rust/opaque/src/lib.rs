mod client;

pub use client::call;

use jni::objects::{JClass, JString};
use jni::sys::jstring;
use jni::JNIEnv;

/// `OpaqueNative.call(op, args)` on the Kotlin side.
#[no_mangle]
pub extern "system" fn Java_com_victorgo_chat_OpaqueNative_call<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    op: JString<'local>,
    args: JString<'local>,
) -> jstring {
    // A panic must not cross the JNI boundary.
    let answer = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let op: String = env.get_string(&op).map(Into::into).unwrap_or_default();
        let args: String = env.get_string(&args).map(Into::into).unwrap_or_default();
        call(&op, &args)
    }))
    .unwrap_or_else(|_| "{\"error\":\"internal\"}".to_string());
    env.new_string(answer)
        .map(|s| s.into_raw())
        .unwrap_or(std::ptr::null_mut())
}
