# Head-to-head results

Frozen public-data rerun; 20 m predictor cells, leave-one-TSA-out.

RMSE% = 100 × RMSE / mean observed volume. Bias% uses the same denominator.

| Model | All paired n=134 RMSE% | Bias% | Recent single plots n=51 RMSE% | Bias% | Recent spatial RMSE% |
| --- | ---: | ---: | ---: | ---: | ---: |
| VRI published values | 66.8 | -0.8 | 67.3 | -5.9 | 67.3 |
| VRI with study forest mask | 67.1 | -1.4 | 67.3 | -5.9 | 67.3 |
| Existing linear LiDAR form | 56.9 | +0.3 | 49.6 | -2.7 | 47.2 |
| Height × cover regression | 71.2 | +2.5 | 47.4 | +2.4 | 50.9 |
| Regularized LiDAR regression | 64.1 | +0.9 | 53.7 | -0.8 | 52.6 |
| Log-volume LiDAR regression | 81.0 | +26.1 | 38.7 | -0.8 | 43.0 |
| LiDAR random forest | 64.3 | -5.8 | 55.9 | -1.2 | 60.3 |
| VRI ratio calibration | 69.1 | +0.8 | 71.7 | +1.7 | 72.0 |
| VRI additive calibration | 68.4 | +2.2 | 70.2 | +1.8 | 69.7 |
| VRI + LiDAR residual correction | 64.3 | +2.0 | 68.0 | +1.4 | 68.3 |
| Joint VRI–LiDAR regression | 58.1 | -0.1 | 55.1 | -0.7 | 54.3 |
| Joint VRI–LiDAR random forest | 61.7 | -5.2 | 56.4 | -1.5 | 60.2 |

The columns represent different populations, so their RMSE percentages are not a controlled test of date filtering.
Recent observations are all single fixed-area plots; time, support, geography and sampling program are confounded.
The separate common_recent_holdout.json compares training cohorts on exactly the same 51 test sites.

## Same recent test sites, different training cohorts

| Model | n | Broad training RMSE% | Recent-only training RMSE% |
| --- | ---: | ---: | ---: |
| VRI published values | 51 | 67.3 | 67.3 |
| VRI with study forest mask | 51 | 67.3 | 67.3 |
| Existing linear LiDAR form | 51 | 42.6 | 49.6 |
| Height × cover regression | 51 | 50.5 | 47.4 |
| Regularized LiDAR regression | 51 | 46.5 | 53.7 |
| Log-volume LiDAR regression | 51 | 75.5 | 38.7 |
| LiDAR random forest | 51 | 42.1 | 55.9 |
| VRI ratio calibration | 51 | 69.0 | 71.7 |
| VRI additive calibration | 51 | 68.4 | 70.2 |
| VRI + LiDAR residual correction | 51 | 65.5 | 68.0 |
| Joint VRI–LiDAR regression | 51 | 52.8 | 55.1 |
| Joint VRI–LiDAR random forest | 51 | 42.9 | 56.4 |
