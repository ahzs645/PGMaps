<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis simplifyAlgorithm="0" version="3.30.0-'s-Hertogenbosch" simplifyMaxScale="1" readOnly="0" styleCategories="AllStyleCategories" simplifyDrawingTol="1" hasScaleBasedVisibilityFlag="0" labelsEnabled="0" simplifyLocal="1" symbologyReferenceScale="-1" minScale="100000000" maxScale="0" simplifyDrawingHints="0">
  <fieldConfiguration>
    <field name="fid" configurationFlags="None">
      <editWidget type="TextEdit">
        <config>
          <Option type="Map">
            <Option name="IsMultiline" type="bool" value="false"/>
            <Option name="UseHtml" type="bool" value="false"/>
          </Option>
        </config>
      </editWidget>
    </field>
    <field name="site" configurationFlags="None">
      <editWidget type="TextEdit">
        <config>
          <Option type="Map">
            <Option name="IsMultiline" type="bool" value="false"/>
            <Option name="UseHtml" type="bool" value="false"/>
          </Option>
        </config>
      </editWidget>
    </field>
    <field name="reach_number" configurationFlags="None">
      <editWidget type="TextEdit">
        <config>
          <Option type="Map">
            <Option name="IsMultiline" type="bool" value="false"/>
            <Option name="UseHtml" type="bool" value="false"/>
          </Option>
        </config>
      </editWidget>
    </field>
    <field name="type_hab_unit" configurationFlags="None">
      <editWidget type="ValueMap">
        <config>
          <Option type="Map">
            <Option name="map" type="List">
              <Option type="Map">
                <Option name="Pool" type="QString" value="P"/>
              </Option>
              <Option type="Map">
                <Option name="Glide" type="QString" value="G"/>
              </Option>
              <Option type="Map">
                <Option name="Riffle" type="QString" value="R"/>
              </Option>
              <Option type="Map">
                <Option name="Cascade" type="QString" value="C"/>
              </Option>
              <Option type="Map">
                <Option name="Other" type="QString" value="O"/>
              </Option>
            </Option>
          </Option>
        </config>
      </editWidget>
    </field>
    <field name="cat" configurationFlags="None">
      <editWidget type="ValueMap">
        <config>
          <Option type="Map">
            <Option name="map" type="List">
              <Option type="Map">
                <Option name="Primary" type="QString" value="1"/>
              </Option>
              <Option type="Map">
                <Option name="Secondary" type="QString" value="2"/>
              </Option>
              <Option type="Map">
                <Option name="Tertiary" type="QString" value="3"/>
              </Option>
            </Option>
          </Option>
        </config>
      </editWidget>
    </field>
    <field name="spawning_gravel" configurationFlags="None">
      <editWidget type="ValueMap">
        <config>
          <Option type="Map">
            <Option name="map" type="List">
              <Option type="Map">
                <Option name="No suitable gravel patches" type="QString" value="N"/>
              </Option>
              <Option type="Map">
                <Option name="Little suitable spawning gravel areas" type="QString" value="L"/>
              </Option>
              <Option type="Map">
                <Option name="Extensive areas of spawning gravels" type="QString" value="H"/>
              </Option>
            </Option>
          </Option>
        </config>
      </editWidget>
    </field>
    <field name="date" configurationFlags="None">
      <editWidget type="DateTime">
        <config>
          <Option type="Map">
            <Option name="allow_null" type="bool" value="true"/>
            <Option name="calendar_popup" type="bool" value="true"/>
            <Option name="display_format" type="QString" value="yyyy-MM-dd HH:mm:ss"/>
            <Option name="field_format" type="QString" value="yyyy-MM-dd HH:mm:ss"/>
            <Option name="field_iso_format" type="bool" value="false"/>
          </Option>
        </config>
      </editWidget>
    </field>
    <field name="waypoint_start" configurationFlags="None">
      <editWidget type="Range">
        <config>
          <Option type="Map">
            <Option name="AllowNull" type="bool" value="true"/>
            <Option name="Max" type="int" value="2147483647"/>
            <Option name="Min" type="int" value="-2147483648"/>
            <Option name="Precision" type="int" value="0"/>
            <Option name="Step" type="int" value="1"/>
            <Option name="Style" type="QString" value="SpinBox"/>
          </Option>
        </config>
      </editWidget>
    </field>
    <field name="photo_top" configurationFlags="None">
      <editWidget type="ExternalResource">
        <config>
          <Option type="Map">
            <Option name="DocumentViewer" type="int" value="1"/>
            <Option name="DocumentViewerHeight" type="int" value="0"/>
            <Option name="DocumentViewerWidth" type="int" value="0"/>
            <Option name="FileWidget" type="bool" value="true"/>
            <Option name="FileWidgetButton" type="bool" value="true"/>
            <Option name="FileWidgetFilter" type="QString" value=""/>
            <Option name="PropertyCollection" type="Map">
              <Option name="name" type="QString" value=""/>
              <Option name="properties" type="Map">
                <Option name="propertyRootPath" type="Map">
                  <Option name="active" type="bool" value="true"/>
                  <Option name="expression" type="QString" value="@project_home + '/ignore_mobile/photos'"/>
                  <Option name="type" type="int" value="3"/>
                </Option>
              </Option>
              <Option name="type" type="QString" value="collection"/>
            </Option>
            <Option name="RelativeStorage" type="int" value="1"/>
            <Option name="StorageAuthConfigId" type="QString" value=""/>
            <Option name="StorageMode" type="int" value="0"/>
            <Option name="StorageType" type="QString" value=""/>
          </Option>
        </config>
      </editWidget>
    </field>
    <field name="comments" configurationFlags="None">
      <editWidget type="TextEdit">
        <config>
          <Option type="Map">
            <Option name="IsMultiline" type="bool" value="true"/>
            <Option name="UseHtml" type="bool" value="false"/>
          </Option>
        </config>
      </editWidget>
    </field>
  </fieldConfiguration>
  <aliases>
    <alias name="" field="fid" index="0"/>
    <alias name="" field="site" index="1"/>
    <alias name="Reach" field="reach_number" index="3"/>
    <alias name="" field="type_hab_unit" index="5"/>
    <alias name="" field="cat" index="6"/>
    <alias name="" field="spawning_gravel" index="21"/>
    <alias name="Comments on barriers or any other info relevant to survey" field="comments" index="39"/>
    <alias name="Survey date start" field="date" index="42"/>
    <alias name="" field="waypoint_start" index="43"/>
    <alias name="" field="photo_top" index="51"/>
  </aliases>
  <constraints>
    <constraint field="fid" exp_strength="0" constraints="3" notnull_strength="1" unique_strength="1"/>
    <constraint field="site" exp_strength="0" constraints="0" notnull_strength="0" unique_strength="0"/>
    <constraint field="reach_number" exp_strength="0" constraints="0" notnull_strength="0" unique_strength="0"/>
    <constraint field="type_hab_unit" exp_strength="0" constraints="0" notnull_strength="0" unique_strength="0"/>
    <constraint field="cat" exp_strength="0" constraints="0" notnull_strength="0" unique_strength="0"/>
    <constraint field="spawning_gravel" exp_strength="0" constraints="0" notnull_strength="0" unique_strength="0"/>
    <constraint field="comments" exp_strength="0" constraints="0" notnull_strength="0" unique_strength="0"/>
    <constraint field="date" exp_strength="0" constraints="0" notnull_strength="0" unique_strength="0"/>
    <constraint field="waypoint_start" exp_strength="0" constraints="0" notnull_strength="0" unique_strength="0"/>
    <constraint field="photo_top" exp_strength="0" constraints="0" notnull_strength="0" unique_strength="0"/>
  </constraints>
</qgis>
