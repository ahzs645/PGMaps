use std::{
    fs,
    process::{Command, Output},
};
fn scale(case: &str, rows: &str) -> Output {
    let path = std::env::temp_dir().join(format!("pgmaps-scale-{}-{case}.csv", std::process::id()));
    let head="block,footprint_id,scale_footprint_id,definition,scale_definition,net_ha,forecast_m3,scaled_m3";
    fs::write(&path, format!("{head}\n{rows}\n")).unwrap();
    let out = Command::new(env!("CARGO_BIN_EXE_pgmaps-forest"))
        .arg("scale")
        .arg(&path)
        .output()
        .unwrap();
    fs::remove_file(path).unwrap();
    out
}
#[test]
fn scale_cancellation() {
    let o = scale("offset", "one,a,a,x,x,1,85,100\ntwo,b,b,x,x,2,215,200");
    assert!(o.status.success());
    let s = String::from_utf8(o.stderr).unwrap();
    assert!(s.contains("volume_bias_pct=0 absolute_error_pct=10"));
    assert!(String::from_utf8(o.stdout)
        .unwrap()
        .contains("two,2,215,200,15,7.5"));
}
#[test]
fn scale_rejects_partial_or_inconsistent_reports() {
    for (i, s) in [
        "two,a,a,x,x,2,2,3",
        "one,b,b,x,x,2,2,3",
        "two,b,c,x,x,2,2,3",
        "two,b,b,y,x,2,2,3",
        "two,b,b,y,y,2,2,3",
        "two,b,b,x,x,0,2,3",
        "two,b,b,x,x,1,2,-1",
        "two,b,b,x,x,1,NaN,3",
        "two,b,b,x,x,1,2,inf",
        "two,b,b,x,x,1e-305,1e20,2",
    ]
    .iter()
    .enumerate()
    {
        let o = scale(&format!("bad-{i}"), &format!("one,a,a,x,x,1,85,100\n{s}"));
        assert!(!o.status.success() && o.stdout.is_empty(), "{s}");
    }
    for (i, s) in [
        "one,a,a,x,x,1,2,0",
        "one,a,a,x,x,1,1e307,0.01",
        "one,a,a,x,x,1e308,2,3\ntwo,b,b,x,x,1e308,2,3",
    ]
    .iter()
    .enumerate()
    {
        let o = scale(&format!("sum-{i}"), s);
        assert!(!o.status.success() && o.stdout.is_empty(), "{s}");
    }
}
